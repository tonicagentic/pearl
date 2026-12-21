import type { ReactNode } from "react";

export default function SettingsLayout({
  children,
}: {
  readonly children: ReactNode;
}) {
  return (
    <div className="ph-no-capture contents" data-ph-mask="">
      {children}
    </div>
  );
}
