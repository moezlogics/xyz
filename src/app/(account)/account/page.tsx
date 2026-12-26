import { getMember, publicMember } from "@/lib/auth";
import AcctTopNav from "@/components/account/TopNav";
import AccountHome from "@/components/account/AccountHome";

export const dynamic = "force-dynamic";
export const metadata = { title: { absolute: "My Account" }, description: "Manage your profile and saved novels.", robots: "noindex, nofollow", alternates: { canonical: "/account/" } };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ need_phone?: string }> }) {
  const m = await getMember();
  const needPhone = !!(await searchParams).need_phone && !!m && !m.phone;
  return (
    <>
      <AcctTopNav title="Account" back="/" />
      <AccountHome member={m ? publicMember(m) : null} needPhone={needPhone} />
    </>
  );
}
