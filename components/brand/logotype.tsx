import type { SVGProps } from "react";

import type { ProductId } from "@/lib/brand/products";
import { PRODUCTS } from "@/lib/brand/products";
import { LOGOTYPE_PATHS } from "@/components/brand/logotype-paths";
import { cn } from "@/lib/utils";

export type LogotypeProps = Omit<
  SVGProps<SVGSVGElement>,
  "children" | "viewBox" | "role" | "aria-label"
> & {
  readonly product: ProductId;
  readonly "aria-label"?: string;
};

export function Logotype({
  product,
  className,
  "aria-label": ariaLabel,
  ...props
}: LogotypeProps) {
  const path = LOGOTYPE_PATHS[product];
  const label = ariaLabel ?? PRODUCTS[product];

  return (
    <svg
      aria-label={label}
      className={cn("inline-block h-8 w-auto", className)}
      fill="none"
      role="img"
      viewBox={path.viewBox}
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <path d={path.d} fill="currentColor" />
    </svg>
  );
}
