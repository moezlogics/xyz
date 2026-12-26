import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/admin";
import { col } from "@/lib/db";
import AdminShell from "@/components/admin/AdminShell";

export const dynamic = "force-dynamic";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const a = await requireAdmin();
  const [pending, newMsgs, wNovels, wCovers, wReported] = await Promise.all([
    (await col.comments()).countDocuments({ status: "pending" }),
    (await col.contact()).countDocuments({ status: "new" }),
    (await col.posts()).countDocuments({ review: "pending" }),
    (await col.coverRequests()).countDocuments({ status: "pending" }),
    (await col.comments()).countDocuments({ reported: true }),
  ]);
  return (
    <AdminShell user={{ username: a.username, role: a.role, pic: a.profile_pic || "" }} badges={{ comments: pending, contact: newMsgs, writers: wNovels + wCovers + wReported }}>
      {children}
    </AdminShell>
  );
}
