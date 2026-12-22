import {
  ACADEMY_FAQ,
  ACADEMY_FAQ_HEADING,
  ACADEMY_FAQ_INTRO,
} from '@/lib/academyFaq'

/** The written answers. Plain markup, so the build can render it to HTML. */
export function AcademyFaq() {
  return (
    <section
      aria-labelledby="academy-faq"
      className="mx-auto max-w-4xl space-y-6"
    >
      <div>
        <h2
          id="academy-faq"
          className="text-2xl font-semibold tracking-[-0.01em]"
        >
          {ACADEMY_FAQ_HEADING}
        </h2>
        <p className="mt-2 text-fg-muted">{ACADEMY_FAQ_INTRO}</p>
      </div>
      <div className="space-y-4">
        {ACADEMY_FAQ.map((q) => (
          <article key={q.id} id={q.id} className="rounded-3xl bg-surface p-6">
            <h3 className="text-lg font-semibold">{q.question}</h3>
            <p className="mt-2 text-fg-muted">{q.answer}</p>
          </article>
        ))}
      </div>
    </section>
  )
}
