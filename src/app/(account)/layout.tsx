import "@/styles/icons-account.css";
import "@/styles/account_app.css";
import "@/styles/auth.css";
import "@/styles/account.css";
import type { ReactNode } from "react";
import HtmlShell from "@/components/HtmlShell";
import AppShell from "@/components/xyz/AppShell";

export const metadata = { robots: "noindex, nofollow" };

export default async function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <HtmlShell bodyClass="xyz-app font-sans antialiased page-account-app">
      <AppShell>{children}</AppShell>
    </HtmlShell>
  );
}
