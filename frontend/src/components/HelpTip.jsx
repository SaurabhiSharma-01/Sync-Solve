import React, { useState } from "react";

/** Accessible "?" tooltip with a single plain-English sentence explanation. */
export default function HelpTip({ text, label = "Explain this term" }) {
  const [open, setOpen] = useState(false);

  return (
    <span className="relative inline-flex items-center align-middle ml-1">
      <button
        type="button"
        aria-label={label}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-[#B8AC96] bg-[#F4EFE6] text-[10px] font-bold leading-none text-[#534B41] transition hover:border-[#1F1B16] hover:text-[#1F1B16]"
      >
        ?
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute bottom-full left-1/2 z-50 mb-2 w-60 -translate-x-1/2 rounded-lg border border-[#D9D0BF] bg-[#FFFFFF] px-3 py-2 text-left text-[13px] font-normal leading-snug text-[#1F1B16] shadow-paper pointer-events-none"
        >
          {text}
        </span>
      )}
    </span>
  );
}
