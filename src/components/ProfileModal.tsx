"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { ALLERGENS, CITIES, DIETS, type Diet } from "@/lib/constants";
import type { PublicUser } from "@/lib/types";

interface ProfileModalProps {
  user: PublicUser;
  open: boolean;
  onClose: () => void;
  onSaved: (user: PublicUser) => void;
}

export function ProfileModal({ user, open, onClose, onSaved }: ProfileModalProps) {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.city);
  const [addressText, setAddressText] = useState(user.addressText);
  const [diet, setDiet] = useState<Diet>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [defaultBudget, setDefaultBudget] = useState(user.defaultBudget);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const toggleAllergen = (a: string) => {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  };

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          city,
          addressText,
          diet,
          allergens,
          defaultBudget,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not update profile.");
        return;
      }
      onSaved(data.user);
      onClose();
    } catch {
      setError("Network error saving profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-[#e8e5df] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#e8e5df]">
          <h2 className="font-semibold text-sm text-[#171717]">
            Dietary preferences &amp; address
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#f4f3ef] text-[#5f5c56] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#5f5c56] mb-1">Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#e0dcd4] bg-white focus:outline-none focus:border-[#171717]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#5f5c56] mb-1">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value as PublicUser["city"])}
                className="w-full px-2.5 py-2 text-sm rounded-lg border border-[#e0dcd4] bg-white focus:outline-none focus:border-[#171717]"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5f5c56] mb-1">
                Budget (₹)
              </label>
              <input
                type="number"
                min={100}
                max={50000}
                value={defaultBudget}
                onChange={(e) => setDefaultBudget(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#e0dcd4] bg-white focus:outline-none focus:border-[#171717]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5f5c56] mb-1">
              Delivery address
            </label>
            <input
              type="text"
              required
              value={addressText}
              onChange={(e) => setAddressText(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#e0dcd4] bg-white focus:outline-none focus:border-[#171717]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5f5c56] mb-1.5">Diet</label>
            <div className="grid grid-cols-4 gap-1.5">
              {DIETS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDiet(d)}
                  className={`py-1.5 text-xs font-medium rounded-lg border capitalize cursor-pointer ${
                    diet === d
                      ? "bg-[#171717] text-white border-[#171717]"
                      : "bg-white text-[#5f5c56] border-[#e0dcd4] hover:border-[#b9b4aa]"
                  }`}
                >
                  {d === "eggetarian" ? "egg" : d}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5f5c56] mb-1.5">
              Allergens
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ALLERGENS.map((a) => {
                const active = allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAllergen(a)}
                    className={`px-2.5 py-1 text-xs rounded-md border cursor-pointer ${
                      active
                        ? "bg-[#fef2f2] text-[#b91c1c] border-[#fca5a5] font-medium"
                        : "bg-white text-[#5f5c56] border-[#e0dcd4] hover:border-[#b9b4aa]"
                    }`}
                  >
                    {a.replace("_", " ")}
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <p className="text-xs text-[#b91c1c] bg-[#fef2f2] border border-[#fecaca] rounded-lg p-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-lg bg-[#d93829] hover:bg-[#be2f21] text-white text-sm font-medium transition cursor-pointer disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </form>
      </div>
    </div>
  );
}
