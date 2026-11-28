import { cn } from "@/lib/utils"

function Skeleton({
  className,
  ...props
}) {
  return (
    <div
      className={cn("bh-shimmer rounded-md bg-white/[0.05]", className)}
      {...props}
    />
  );
}

export { Skeleton }
