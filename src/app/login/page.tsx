import Link from "next/link";
import { redirect } from "next/navigation";
import { login } from "@/lib/actions";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { brandStyle } from "@/lib/branding";
import { Field, Star8, btnPrimary, inputCls } from "@/components/ui";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; center?: string }>;
}) {
  const user = await getCurrentUser();
  if (user) redirect("/dashboard");
  const { error, center: centerSlug } = await searchParams;

  const center = centerSlug
    ? await prisma.center.findUnique({ where: { slug: centerSlug } })
    : null;

  return (
    <div className="flex min-h-screen flex-col lg:flex-row" style={brandStyle(center?.brandColor)}>
      {/* Brand panel — the dark anchor. Full column on desktop, header band on mobile. */}
      <section className="relative flex flex-col justify-between overflow-hidden bg-shell px-6 py-8 sm:px-10 lg:w-[44%] lg:px-14 lg:py-12">
        {/* Abstract Islamic art strokes: mihrab arches + eight-point star */}
        <svg
          aria-hidden
          className="pointer-events-none absolute bottom-0 left-0 hidden h-[460px] w-[420px] lg:block"
          viewBox="0 0 420 460"
          fill="none"
        >
          <g stroke="var(--color-shell-text)" strokeWidth="2">
            <path d="M -40 460 V 200 A 200 200 0 0 1 360 200 V 460" strokeOpacity="0.07" />
            <path d="M 10 460 V 200 A 150 150 0 0 1 310 200 V 460" strokeOpacity="0.10" />
            <path d="M 60 460 V 200 A 100 100 0 0 1 260 200 V 460" strokeOpacity="0.13" />
          </g>
        </svg>
        <svg
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 h-[300px] w-[300px] lg:h-[380px] lg:w-[380px]"
          viewBox="0 0 380 380"
          fill="none"
        >
          <g stroke="var(--color-shell-text)" strokeWidth="2">
            <rect x="40" y="40" width="300" height="300" strokeOpacity="0.09" />
            <rect x="40" y="40" width="300" height="300" transform="rotate(45 190 190)" strokeOpacity="0.09" />
            <rect x="95" y="95" width="190" height="190" strokeOpacity="0.06" />
            <rect x="95" y="95" width="190" height="190" transform="rotate(45 190 190)" strokeOpacity="0.06" />
          </g>
        </svg>

        <div className="relative flex items-center gap-3">
          {center?.logoData ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={center.logoData}
              alt={`${center.name} logo`}
              className="h-11 w-11 rounded-xl border border-shell-line bg-white object-contain"
            />
          ) : (
            <span className="arch flex h-11 w-9 items-end justify-center bg-shell-raise pb-1.5 text-shell-text">
              <Star8 className="h-4 w-4" />
            </span>
          )}
          <div>
            <p className="font-display text-lg leading-tight text-shell-text">
              {center ? center.name : "Tarbiyah"}
            </p>
            <p className="text-xs text-shell-muted">
              {center ? `${center.city}, ${center.country}` : "Islamic center administration"}
            </p>
          </div>
        </div>

        <div className="relative mt-8 lg:mt-0">
          <p className="font-arabic text-3xl leading-relaxed text-gold-bright lg:text-4xl" dir="rtl">
            بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
          </p>
          <p className="mt-4 max-w-sm font-display text-xl leading-snug text-shell-text lg:text-2xl">
            Run your center with barakah, not paperwork.
          </p>
          {center && (
            <p className="mt-3 text-xs text-shell-muted">
              powered by Tarbiyah <span className="font-arabic" dir="rtl">تربية</span>
            </p>
          )}
        </div>

        <div className="hidden lg:block" />
      </section>

      {/* Form side — mist canvas, white card */}
      <section className="flex flex-1 items-center justify-center bg-mist px-4 py-10">
        <div className="w-full max-w-md">
          <div className="arch-card border border-line bg-white px-6 pb-8 pt-9 sm:px-10">
            <h1 className="text-center font-display text-2xl text-ink">Sign in</h1>
            <p className="mt-1 text-center text-sm text-ink-soft">
              {center ? `to ${center.name}` : "to your center"}
            </p>

            {error && (
              <p className="mt-5 rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">
                That email and password don&rsquo;t match. Try again.
              </p>
            )}

            <form action={login} className="mt-6 space-y-4">
              {center && <input type="hidden" name="center" value={center.slug} />}
              <Field label="Email">
                <input name="email" type="email" required autoComplete="email" className={inputCls} placeholder="you@example.com" />
              </Field>
              <Field label="Password">
                <input name="password" type="password" required autoComplete="current-password" className={inputCls} placeholder="••••••••" />
              </Field>
              <button type="submit" className={`${btnPrimary} w-full`}>
                Sign in
              </button>
            </form>
          </div>

          {!center && (
            <div className="mt-4 rounded-xl border border-line bg-white/70 p-4 text-xs text-ink-soft">
              <p className="font-semibold text-ink">Demo accounts (password: tarbiyah123)</p>
              <ul className="mt-1.5 space-y-0.5">
                <li>super@tarbiyah.app — Super Admin (all centers)</li>
                <li>admin@alnoor.example — Center Admin, Al-Noor</li>
                <li>ahmad@alnoor.example — Teacher, Al-Noor</li>
                <li>parent@alnoor.example — Parent, Al-Noor</li>
              </ul>
            </div>
          )}

          <p className="mt-4 text-center text-sm">
            <Link href="/" className="font-semibold text-primary hover:underline">
              ← Back to home
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}
