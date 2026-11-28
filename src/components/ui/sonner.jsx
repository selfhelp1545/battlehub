"use client";
import { useTheme } from "next-themes";
import { Toaster as Sonner } from "sonner";

const Toaster = ({
  ...props
}) => {
  const { theme = "dark" } = useTheme();

  return (
    <Sonner
      theme={theme}
      position="top-center"
      className="toaster group"
      style={{
        top: 'calc(env(safe-area-inset-top, 0px) + 58px)',
        zIndex: 99999,
        pointerEvents: 'none'
      }}
      duration={2200}
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-zinc-900/95 group-[.toaster]:backdrop-blur-xl group-[.toaster]:text-zinc-100 group-[.toaster]:border group-[.toaster]:border-white/10 group-[.toaster]:shadow-lg group-[.toaster]:!px-3.5 group-[.toaster]:!py-1.5 group-[.toaster]:!rounded-full group-[.toaster]:!w-max group-[.toaster]:!max-w-[88vw] group-[.toaster]:!min-w-0 group-[.toaster]:!min-h-0 group-[.toaster]:!text-xs font-semibold flex items-center justify-center gap-2 overflow-hidden transition-all pointer-events-auto",
          error:
            "group-[.toaster]:!bg-zinc-900/95 group-[.toaster]:!border-red-500/30 group-[.toaster]:!text-zinc-100",
          success:
            "group-[.toaster]:!bg-zinc-900/95 group-[.toaster]:!border-white/10 group-[.toaster]:!text-zinc-100",
          warning:
            "group-[.toaster]:!bg-zinc-900/95 group-[.toaster]:!border-amber-500/30 group-[.toaster]:!text-zinc-100",
          info:
            "group-[.toaster]:!bg-zinc-900/95 group-[.toaster]:!border-[#F35F03]/30 group-[.toaster]:!text-zinc-100",
          description: "group-[.toast]:!text-zinc-400 group-[.toast]:!text-[11px] group-[.toast]:mt-0.5 group-[.toast]:!font-normal",
          actionButton:
            "group-[.toast]:bg-[#F35F03] group-[.toast]:text-white group-[.toast]:hover:bg-[#ff6e1a] group-[.toast]:font-bold group-[.toast]:rounded-full group-[.toast]:!px-3 group-[.toast]:!py-1 group-[.toast]:!text-[10px] group-[.toast]:uppercase group-[.toast]:tracking-wider transition-colors border-none",
          cancelButton:
            "group-[.toast]:bg-zinc-800 group-[.toast]:text-zinc-300 group-[.toast]:hover:text-white group-[.toast]:hover:bg-zinc-700 border-none rounded-full transition-colors",
          closeButton: 
            "group-[.toast]:!bg-transparent group-[.toast]:hover:!bg-white/10 group-[.toast]:!text-zinc-400 group-[.toast]:hover:!text-white group-[.toast]:!border-none transition-all",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
