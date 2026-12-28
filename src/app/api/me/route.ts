import { getAdmin, getMember, publicMember } from "@/lib/auth";
import { col } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const [m, a] = await Promise.all([getMember(), getAdmin()]);
  // a Writer Studio login: the novel page lets them answer readers as the writer
  const w = m?.writer_id ? await (await col.writers()).findOne({ _id: m.writer_id }, { projection: { name: 1 } }) : null;
  return Response.json(
    { member: m ? publicMember(m) : null, admin: a ? { username: a.username } : null, writer: w ? { id: w._id, name: w.name } : null },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
