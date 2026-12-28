"use client";
import "@/styles/comments.css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CommentView } from "@/lib/data";
import { avatarColor, formatDate, initial, mediaUrl } from "@/lib/utils";
import { getGuestName, setGuestName } from "@/lib/readerStore";
import { useMe } from "../useMe";

type Msg = { type: "ok" | "warn" | "err"; text: string };
type ReplyTarget = { targetId: number; threadId: number; name: string };

const MAX_LEN = 2000;
const THREADS_PAGE = 15;
const REPLIES_PREVIEW = 3;
// quick check in the browser so obvious links fail instantly (the server checks everything again)
const LINK_HINT = /(h\s*t\s*t\s*p\s*s?\s*:\s*\/\s*\/|\bwww\s*\.|\b[a-z0-9-]{2,}\s*\.\s*(com|net|org|pk|io|xyz|info|biz|link|online)\b|\b(wa|t)\.me\b|bit\.ly|tinyurl)/i;
const mineKey = (postId: number) => `kn_my_comments_${postId}`;

function loadMine(postId: number): CommentView[] {
  try {
    const l = JSON.parse(sessionStorage.getItem(mineKey(postId)) || "[]");
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
}
function saveMine(postId: number, list: CommentView[]) {
  try {
    sessionStorage.setItem(mineKey(postId), JSON.stringify(list.slice(-20)));
  } catch {}
}

function Avatar({ c }: { c: CommentView }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="sp-comment-avatar-wrap">
      {c.avatar && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={mediaUrl(c.avatar)} className="sp-comment-avatar" alt={c.name} loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <div className="guest-letter-avatar" style={{ backgroundColor: avatarColor(c.name) }}>
          {initial(c.name)}
        </div>
      )}
    </div>
  );
}

function Alert({ m }: { m: Msg }) {
  return (
    <div className={`sp-alert sp-alert-${m.type}`} role={m.type === "err" ? "alert" : "status"}>
      <i className={`fa-solid ${m.type === "ok" ? "fa-circle-check" : m.type === "warn" ? "fa-circle-exclamation" : "fa-triangle-exclamation"}`}></i> {m.text}
    </div>
  );
}

const SendIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 12 20 4l-6 16-3-7z" />
    <path d="m11 13 9-9" />
  </svg>
);

/**
 * The comment box: one line that grows as you type, a round send button beside it.
 * Guests type their name once; after that it shows "Posting as …" (with Change).
 */
function Composer({
  postId,
  target,
  loggedIn,
  meName,
  asWriter = false,
  onPosted,
  onCancel,
}: {
  postId: number;
  target?: ReplyTarget;
  loggedIn: boolean;
  meName: string;
  /** the novel's own writer is signed in: it posts with the Writer label */
  asWriter?: boolean;
  onPosted: (c: CommentView | null, msg: Msg) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState("");
  const [askName, setAskName] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg | null>(null);
  const [wait, setWait] = useState(0);
  const started = useRef(0);
  const hp = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const reply = !!target;

  useEffect(() => {
    started.current = Date.now();
    const saved = getGuestName();
    setName(saved);
    setAskName(saved.trim().length < 2);
    if (reply) box.current?.focus({ preventScroll: false });
  }, [reply]);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  // the box grows with the text (up to ~8 lines, then it scrolls)
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    // scrollHeight leaves out the border, so add it back or a scrollbar shows up
    const full = el.scrollHeight + el.offsetHeight - el.clientHeight;
    el.style.height = `${Math.min(full, 220)}px`;
    el.style.overflowY = full > 220 ? "auto" : "hidden";
  }, [message]);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || wait > 0) return;
    const text = message.trim();
    const who = name.trim();
    if (!loggedIn && who.length < 2) {
      setAskName(true);
      setMsg({ type: "err", text: "Please write your name first." });
      setTimeout(() => nameBox.current?.focus(), 0);
      return;
    }
    if (!text) return setMsg({ type: "err", text: "Please write a comment." });
    if (LINK_HINT.test(text) || LINK_HINT.test(who)) return setMsg({ type: "err", text: "Links and website names are not allowed in comments." });
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/comments/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          post_id: postId,
          parent_id: target?.targetId || null,
          name: who,
          message: text,
          website: hp.current?.value || "",
          elapsed: Date.now() - started.current,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        if (!loggedIn && who) {
          setGuestName(who);
          setAskName(false);
        }
        setMessage("");
        const m: Msg = { type: d.comment?.pending || !d.comment ? "warn" : "ok", text: d.message || "Comment posted!" };
        if (!reply) setMsg(m);
        onPosted(d.comment || null, m);
      } else {
        if (r.status === 429 && d.retryAfter) setWait(Number(d.retryAfter) || 0);
        setMsg({ type: r.status === 429 || r.status === 409 ? "warn" : "err", text: d.error || "Could not post. Please try again." });
      }
    } catch {
      setMsg({ type: "err", text: "Network error. Please check your internet and try again." });
    }
    setBusy(false);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit();
    if (e.key === "Escape" && onCancel) onCancel();
  };

  const left = MAX_LEN - message.length;
  const typing = message.length > 0;

  return (
    <form onSubmit={submit} className={`nc-box${reply ? " nc-box-reply" : ""}`} noValidate>
      {msg ? <Alert m={msg} /> : null}
      {/* bots fill every field; people never see this one */}
      <input ref={hp} type="text" name="website" tabIndex={-1} autoComplete="off" className="sp-hp" aria-hidden="true" defaultValue="" />
      {!loggedIn && askName ? (
        <input ref={nameBox} className="nc-name" type="text" placeholder="Your name" aria-label="Your name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="name" enterKeyHint="next" />
      ) : null}
      <div className="nc-row">
        <textarea
          ref={box}
          className="nc-text"
          rows={1}
          placeholder={reply ? `Reply to ${target!.name}…` : "Write a comment…"}
          aria-label={reply ? `Reply to ${target!.name}` : "Write a comment"}
          value={message}
          onChange={(e) => setMessage(e.target.value.slice(0, MAX_LEN))}
          onKeyDown={onKey}
          maxLength={MAX_LEN}
        />
        <button type="submit" className="nc-send" disabled={busy || wait > 0 || !message.trim()} aria-label={reply ? "Post reply" : "Post comment"} title={reply ? "Post reply" : "Post comment"}>
          {busy ? <span className="nc-spin" aria-hidden="true" /> : wait > 0 ? `${wait}s` : <SendIcon />}
        </button>
      </div>
      {(!loggedIn && !askName) || (loggedIn && meName) ? (
        <div className="nc-meta">
          {!loggedIn && !askName ? (
            <span className="nc-as">
              Posting as <b>{name}</b>{" "}
              <button type="button" onClick={() => setAskName(true)}>
                Change
              </button>
            </span>
          ) : loggedIn && meName ? (
            <span className="nc-as">
              {reply ? "Replying" : "Posting"} as <b>{meName}</b>
              {asWriter ? (
                <span className="sp-comment-badge-writer nc-as-writer">
                  <i className="fa-solid fa-feather-pointed" style={{ fontSize: "0.55rem", marginRight: 3 }}></i>Writer
                </span>
              ) : null}
            </span>
          ) : null}
        </div>
      ) : null}
      {typing ? <p className={`nc-hint${left < 50 ? " low" : ""}`}>{left < 300 ? `${left} characters left. ` : ""}No links or phone numbers, please.</p> : null}
    </form>
  );
}

/** Writer Studio comment actions (like / report), used by the writer on their own novel page. */
async function studioCall(body: Record<string, unknown>): Promise<{ ok?: boolean; error?: string }> {
  try {
    const r = await fetch("/api/studio/comments/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return await r.json();
  } catch {
    return { ok: false, error: "No internet connection. Try again." };
  }
}

export default function Comments({ postId, writerId, comments }: { postId: number; writerId?: number; comments: CommentView[] }) {
  const me = useMe();
  const loggedIn = !!(me?.member || me?.admin);
  // the novel's own writer, signed in with their Writer Studio login: replies go out as the writer
  const author = !!writerId && me?.writer?.id === writerId;
  const meName = author ? me!.writer!.name : me?.admin?.username || me?.writer?.name || me?.member?.name || "";
  const [likes, setLikes] = useState<Record<number, boolean>>({});
  const [reported, setReported] = useState<Set<number>>(new Set());
  const like = async (id: number, on: boolean) => {
    setLikes((l) => ({ ...l, [id]: on }));
    const r = await studioCall({ op: "like", id, on });
    if (!r.ok) setLikes((l) => ({ ...l, [id]: !on }));
  };
  const report = async (id: number) => {
    if (!confirm("Report this comment to Kitab Nagri? They will check it.")) return;
    const r = await studioCall({ op: "report", id });
    if (r.ok) setReported((s) => new Set(s).add(id));
  };
  const [mine, setMine] = useState<CommentView[]>([]);
  const [replyFor, setReplyFor] = useState<ReplyTarget | null>(null);
  const [threadMsg, setThreadMsg] = useState<{ threadId: number; msg: Msg } | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [shown, setShown] = useState(THREADS_PAGE);
  const [fresh, setFresh] = useState<number | null>(null);

  // the reader's own comments from this visit (also the ones still waiting for review)
  useEffect(() => setMine(loadMine(postId)), [postId]);

  const all = useMemo(() => {
    const byId = new Map<number, CommentView>();
    comments.forEach((c) => byId.set(c.id, c));
    mine.forEach((c) => {
      const server = byId.get(c.id);
      // once the page has it, the server copy wins (approved + real avatar)
      if (!server) byId.set(c.id, c);
    });
    return [...byId.values()];
  }, [comments, mine]);

  const { parents, replies, count } = useMemo(() => {
    const ids = new Set(all.map((c) => c.id));
    const parents = all.filter((c) => !c.parent_id || !ids.has(c.parent_id)).sort((a, b) => b.id - a.id);
    const replies = new Map<number, CommentView[]>();
    all
      .filter((c) => c.parent_id && ids.has(c.parent_id))
      .sort((a, b) => a.id - b.id)
      .forEach((c) => replies.set(c.parent_id!, [...(replies.get(c.parent_id!) || []), c]));
    return { parents, replies, count: all.filter((c) => !c.pending).length };
  }, [all]);

  // keep the stored list small: drop comments the server page already shows
  useEffect(() => {
    if (!mine.length) return;
    const serverIds = new Set(comments.map((c) => c.id));
    const left = mine.filter((c) => !serverIds.has(c.id));
    if (left.length !== mine.length) {
      setMine(left);
      saveMine(postId, left);
    }
  }, [comments, mine, postId]);

  useEffect(() => {
    if (!fresh) return;
    const el = document.getElementById(`comment-${fresh}`);
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    const t = setTimeout(() => setFresh(null), 4000);
    return () => clearTimeout(t);
  }, [fresh]);

  const posted = useCallback(
    (threadId: number | null) => (c: CommentView | null, msg: Msg) => {
      if (c) {
        setMine((prev) => {
          const next = [...prev.filter((x) => x.id !== c.id), c];
          saveMine(postId, next);
          return next;
        });
        setFresh(c.id);
      }
      if (threadId) {
        setReplyFor(null);
        setExpanded((s) => new Set(s).add(threadId));
        setThreadMsg({ threadId, msg });
      } else setThreadMsg(null);
    },
    [postId],
  );

  const openReply = (c: CommentView, threadId: number) => {
    setThreadMsg(null);
    setReplyFor((cur) => (cur?.targetId === c.id ? null : { targetId: c.id, threadId, name: c.name }));
  };

  const node = (c: CommentView, threadId: number) => {
    const liked = likes[c.id] ?? !!c.liked;
    return (
      <div className={`sp-comment-node${fresh === c.id ? " sp-comment-new" : ""}`} id={`comment-${c.id}`} key={c.id}>
        <Avatar c={c} />
        <div className="nc-body">
          <div className="sp-comment-content">
            <div className="sp-comment-header">
              <div className="sp-comment-author-wrap">
                <span className="sp-comment-author-name">{c.name}</span>
                {c.writer ? (
                  <span className="sp-comment-badge-writer">
                    <i className="fa-solid fa-feather-pointed" style={{ fontSize: "0.55rem", marginRight: 3 }}></i>Writer
                  </span>
                ) : null}
                {c.is_admin ? (
                  <span className="sp-comment-badge-admin">
                    <i className="fa-solid fa-user-shield" style={{ fontSize: "0.55rem", marginRight: 2.5 }}></i>Admin
                  </span>
                ) : null}
                {c.pending ? <span className="sp-comment-pending">Awaiting review</span> : null}
              </div>
            </div>
            {c.reply_to ? (
              <div className="sp-reply-to">
                <i className="fa-solid fa-reply"></i> {c.reply_to}
              </div>
            ) : null}
            <div className="sp-comment-text" style={{ whiteSpace: "pre-line" }}>
              {c.message}
            </div>
            {liked ? (
              <div className="sp-comment-liked">
                <i className="fa-solid fa-heart"></i> Liked by the writer
              </div>
            ) : null}
          </div>
          <div className="sp-comment-actions">
            <span className="sp-comment-date" suppressHydrationWarning>
              {formatDate(c.created_at)}
            </span>
            {!c.pending ? (
              <button type="button" className="sp-comment-action-btn" onClick={() => openReply(c, threadId)} aria-expanded={replyFor?.targetId === c.id}>
                {replyFor?.targetId === c.id ? "Cancel" : "Reply"}
              </button>
            ) : null}
            {author && !c.writer && !c.pending ? (
              <>
                <button type="button" className={`sp-comment-action-btn nc-like${liked ? " on" : ""}`} aria-pressed={liked} onClick={() => like(c.id, !liked)}>
                  <i className={liked ? "fa-solid fa-heart" : "fa-regular fa-heart"}></i> {liked ? "Liked" : "Like"}
                </button>
                <button type="button" className="sp-comment-action-btn nc-report" disabled={reported.has(c.id)} onClick={() => report(c.id)}>
                  <i className="fa-regular fa-flag"></i> {reported.has(c.id) ? "Reported" : "Report"}
                </button>
              </>
            ) : null}
          </div>
          {replyFor?.targetId === c.id ? (
            <div className="sp-reply-form-wrap">
              <Composer key={c.id} postId={postId} target={replyFor} loggedIn={loggedIn} meName={meName} asWriter={author} onPosted={posted(threadId)} onCancel={() => setReplyFor(null)} />
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <div id="comments" className="nc">
      <h2 className="sp-comments-title">
        Comments <span className="nc-count">{count}</span>
      </h2>
      <Composer postId={postId} loggedIn={loggedIn} meName={meName} asWriter={author} onPosted={posted(null)} />
      {parents.length ? (
        <div className="nc-list">
          {parents.slice(0, shown).map((c) => {
            const list = replies.get(c.id) || [];
            const open = expanded.has(c.id) || list.length <= REPLIES_PREVIEW + 1;
            const visible = open ? list : list.slice(0, REPLIES_PREVIEW);
            return (
              <div className="sp-comment-thread" id={`comment-thread-${c.id}`} key={c.id}>
                {node(c, c.id)}
                {list.length ? (
                  <div className="sp-comment-replies-list">
                    {visible.map((r) => node(r, c.id))}
                    {!open ? (
                      <button type="button" className="sp-comment-action-btn sp-more-replies" onClick={() => setExpanded((s) => new Set(s).add(c.id))}>
                        View {list.length - visible.length} more {list.length - visible.length === 1 ? "reply" : "replies"}
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {threadMsg?.threadId === c.id ? (
                  <div className="sp-thread-msg">
                    <Alert m={threadMsg.msg} />
                  </div>
                ) : null}
              </div>
            );
          })}
          {parents.length > shown ? (
            <button type="button" className="nc-load-more" onClick={() => setShown((n) => n + THREADS_PAGE)}>
              Show more comments ({parents.length - shown})
            </button>
          ) : null}
        </div>
      ) : (
        <p className="nc-empty">No comments yet. Be the first to say what you think of this novel.</p>
      )}
    </div>
  );
}
