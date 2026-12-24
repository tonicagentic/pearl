import type { ReactNode } from "react";
import { ChatAppShell } from "@/app/_components/chat-app-shell";
import { DemoViewingBanner } from "@/components/demo-profile-switcher";

export default function ChatLayout({ children }: { readonly children: ReactNode }) {
  return (
    <div className="ph-no-capture contents" data-ph-mask="">
      <DemoViewingBanner />
      <ChatAppShell>{children}</ChatAppShell>
    </div>
  );
}
