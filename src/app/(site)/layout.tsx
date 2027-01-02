import "@/styles/icons-base.css";
import type { ReactNode } from "react";
import HtmlShell from "@/components/HtmlShell";
import IconSheet from "@/components/IconSheet";
import AppShell from "@/components/xyz/AppShell";
import Maintenance from "@/components/site/Maintenance";
import ReaderHost from "@/components/reader/ReaderHost";
import { getSettings } from "@/lib/settings";

export const revalidate = 3600;

export default async function SiteLayout({ children }: { children: ReactNode }) {
  const s = await getSettings();
  return (
    <HtmlShell bodyClass="xyz-app font-sans antialiased">
      {s.maintenance_mode ? (
        <Maintenance message={s.maintenance_message} />
      ) : (
        <>
          <AppShell>{children}</AppShell>
          {/* the novel reader stays alive while the visitor moves between pages */}
          <ReaderHost />
          <IconSheet name="site" />
        </>
      )}
    </HtmlShell>
  );
}
