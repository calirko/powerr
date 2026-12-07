export const pageShellClass = "flex min-h-dvh items-center justify-center p-4 text-neutral-100";

// Flat surfaces only: no borders, shadows or gradients; separation comes from fill alone.
// Corners are squircles via the global `corner-shape` rule in index.css.
const disabledClass = "disabled:cursor-not-allowed disabled:opacity-40";

export const frameClass = "relative w-full max-w-lg overflow-hidden rounded-[2rem] bg-neutral-900/80 p-5 backdrop-blur-xl sm:p-6";

export const panelClass = "rounded-2xl bg-white/5 px-4 py-3";

export const iconTileClass = "flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/5";

export const fieldClass =
  "w-full rounded-2xl bg-white/5 px-4 py-3 text-center text-neutral-100 outline-none transition placeholder:text-neutral-600 focus:bg-white/8";

export const primaryButtonClass = `rounded-2xl bg-neutral-200 px-4 py-3 font-medium text-neutral-950 transition enabled:hover:bg-neutral-100 enabled:active:scale-[0.99] ${disabledClass}`;

export const dangerButtonClass = `rounded-2xl bg-rose-500/15 px-4 py-3 font-medium text-rose-100 transition enabled:hover:bg-rose-500/25 enabled:active:scale-[0.99] ${disabledClass}`;

export const secondaryButtonClass = `rounded-2xl bg-white/5 px-4 py-3 font-medium text-neutral-100 transition enabled:hover:bg-white/10 enabled:active:scale-[0.99] ${disabledClass}`;

export const dialogShellClass = "relative w-full max-w-4xl overflow-hidden rounded-[2rem] bg-neutral-900";

export const dialogBackdropClass =
  "fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-3 backdrop-blur-sm sm:items-center sm:p-6";

export const titleClass = "font-display text-2xl tracking-tight";

export const subtitleClass = "max-w-md text-sm text-neutral-500";
// Calm opacity transitions between screens (tw-animate-css, same utilities mkweb uses).
export const screenEnterClass = "animate-in fade-in-0 duration-700 ease-out motion-reduce:animate-none";
export const screenExitClass = "animate-out fade-out-0 duration-500 ease-in fill-mode-forwards motion-reduce:animate-none";
