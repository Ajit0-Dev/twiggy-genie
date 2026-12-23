"use client";

interface DietMarkProps {
  type: "veg" | "jain" | "eggetarian" | "egg" | "nonveg";
  size?: "sm" | "md";
}

/**
 * Authentic Indian FSSAI-style square dietary indicator used across food delivery apps.
 */
export function DietMark({ type, size = "sm" }: DietMarkProps) {
  const outer = size === "sm" ? "w-3.5 h-3.5 rounded-[3px]" : "w-4 h-4 rounded-[4px]";
  const dot = size === "sm" ? "w-1.5 h-1.5" : "w-2 h-2";

  if (type === "veg" || type === "jain") {
    return (
      <span
        className={`${outer} border border-[#15803D] inline-flex items-center justify-center shrink-0 bg-white`}
        title={type === "jain" ? "Jain Friendly" : "Vegetarian"}
      >
        <span className={`${dot} rounded-full bg-[#15803D]`} />
      </span>
    );
  }

  if (type === "egg" || type === "eggetarian") {
    return (
      <span
        className={`${outer} border border-[#B45309] inline-flex items-center justify-center shrink-0 bg-white`}
        title="Contains Egg"
      >
        <span className={`${dot} rounded-full bg-[#B45309]`} />
      </span>
    );
  }

  return (
    <span
      className={`${outer} border border-[#B91C1C] inline-flex items-center justify-center shrink-0 bg-white`}
      title="Non-Vegetarian"
    >
      <span className={`${dot} rounded-full bg-[#B91C1C]`} />
    </span>
  );
}
