"use client";

import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { ALLERGENS, CITIES, DIETS, type Diet } from "@/lib/constants";
import type { PublicUser } from "@/lib/types";

interface AuthGateProps {
  onAuthenticated: (user: PublicUser) => void;
}

export function AuthGate({ onAuthenticated }: AuthGateProps) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState<string>("Bengaluru");
  const [diet, setDiet] = useState<Diet>("veg");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [defaultBudget, setDefaultBudget] = useState(500);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
    );
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/signup";
      const payload =
        mode === "login"
          ? { email, password }
          : { email, password, name, city, diet, allergens, defaultBudget };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Authentication failed.");
        return;
      }
      onAuthenticated(data.user);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoLogin() {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "demo@twiggy.ai",
          password: "Demo@12345",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Demo account unavailable.");
        return;
      }
      onAuthenticated(data.user);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#fafaf8]">
      {/* Left Editorial Food Photography Panel */}
      <div className="hidden lg:flex lg:col-span-6 relative bg-[#efece6] overflow-hidden">
        <img
          src="/images/hero-food.jpg"
          alt="Fresh South Indian masala dosa with chutneys and sambar"
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-black/20" />

        <div className="absolute top-8 left-8">
          <span className="text-white text-xl font-bold tracking-tight">
            twiggy<span className="text-[#ff6b57]">.</span>
          </span>
        </div>

        <div className="absolute bottom-10 left-8 right-10 text-white space-y-2">
          <p className="text-2xl font-semibold tracking-tight leading-snug max-w-md">
            Good food, filtered strictly for how you eat.
          </p>
          <p className="text-sm text-white/80 max-w-sm">
            120 kitchens across Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, and Pune.
          </p>
        </div>
      </div>

      {/* Right Clean Minimal Auth Column */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-[380px] space-y-6">
          {/* Mobile Brand */}
          <div className="lg:hidden">
            <span className="text-xl font-bold tracking-tight text-[#171717]">
              twiggy<span className="text-[#d93829]">.</span>
            </span>
          </div>

          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight text-[#171717]">
              {mode === "login" ? "Sign in to Twiggy" : "Create your account"}
            </h1>
            <p className="text-sm text-[#5f5c56]">
              {mode === "login"
                ? "Order directly with Genie or connect your MCP client."
                : "Set your dietary profile and allergens once — we enforce them everywhere."}
            </p>
          </div>

          {/* Clean Underline Tabs */}
          <div className="flex gap-6 border-b border-[#e8e5df]">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`pb-2.5 text-sm font-medium border-b-2 transition cursor-pointer ${
                mode === "login"
                  ? "border-[#171717] text-[#171717]"
                  : "border-transparent text-[#8c8880] hover:text-[#171717]"
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setError(null);
              }}
              className={`pb-2.5 text-sm font-medium border-b-2 transition cursor-pointer ${
                mode === "signup"
                  ? "border-[#171717] text-[#171717]"
                  : "border-transparent text-[#8c8880] hover:text-[#171717]"
              }`}
            >
              Sign up
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === "signup" && (
              <div>
                <label className="block text-xs font-medium text-[#5f5c56] mb-1">
                  Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Riya Sharma"
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#e0dcd4] bg-white focus:outline-none focus:border-[#171717] transition"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#5f5c56] mb-1">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#e0dcd4] bg-white focus:outline-none focus:border-[#171717] transition"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5f5c56] mb-1">
                Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#e0dcd4] bg-white focus:outline-none focus:border-[#171717] transition"
              />
            </div>

            {mode === "signup" && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#5f5c56] mb-1">
                      City
                    </label>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full px-2.5 py-2.5 text-sm rounded-lg border border-[#e0dcd4] bg-white focus:outline-none focus:border-[#171717]"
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
                      max={10000}
                      value={defaultBudget}
                      onChange={(e) => setDefaultBudget(Number(e.target.value))}
                      className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#e0dcd4] bg-white focus:outline-none focus:border-[#171717]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5f5c56] mb-1.5">
                    Diet
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {DIETS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDiet(d)}
                        className={`py-1.5 text-xs font-medium rounded-lg border capitalize transition cursor-pointer ${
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
                    Allergens to avoid
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLERGENS.map((a) => {
                      const active = allergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`px-2.5 py-1 text-xs rounded-md border transition cursor-pointer ${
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
              </>
            )}

            {error && (
              <p className="text-xs text-[#b91c1c] bg-[#fef2f2] border border-[#fecaca] rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg bg-[#d93829] hover:bg-[#be2f21] text-white text-sm font-medium flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
            >
              {loading
                ? "Please wait…"
                : mode === "login"
                ? "Sign in"
                : "Create account"}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {mode === "login" && (
            <div className="pt-4 border-t border-[#e8e5df] space-y-2">
              <button
                type="button"
                onClick={handleDemoLogin}
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-lg border border-[#dedad2] bg-white hover:bg-[#f4f3ef] text-[#171717] text-xs font-medium transition cursor-pointer disabled:opacity-60"
              >
                Continue with demo account (demo@twiggy.ai)
              </button>
              <p className="text-[11px] text-center text-[#8c8880]">
                Pre-configured as vegetarian, peanut-free, Bengaluru.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
