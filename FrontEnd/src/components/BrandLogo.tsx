import { BRAND } from "@/lib/brand";
import Image from "next/image";
import logoImg from "@/public/logo.svg";

const styles = {
  default: "gap-2 text-[17px] font-bold",
  large: "gap-3 text-[26px] font-bold",
  compact: "gap-2 text-sm font-semibold",
  landing: "gap-1 text-sm font-bold sm:gap-2 sm:text-xl",
  tile: "gap-2 text-sm font-semibold [&>img]:size-12",
};

export function BrandLogo({ size = "default" }: { size?: keyof typeof styles }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap tracking-[-0.025em] text-foreground ${styles[size]}`}>
      CRM
      <Image
        src={logoImg}
        alt=""
        width={42}
        height={42}
        unoptimized
        className="size-[1.62em] shrink-0"
      />
      {BRAND}
    </span>
  );
}
