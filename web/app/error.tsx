'use client'; // Error boundaries must be Client Components.

/**
 * Shown when rendering the page throws: the API is down, or it returned an unexpected error.
 * Expected outcomes (unknown city, invalid input, upstream outage) are normal page states.
 * The error's details are not shown: in production Next.js replaces them with a digest anyway.
 */
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="page">
      <section className="glass notice">
        <h2>The forecast service is out of reach</h2>
        <p>The rankings could not be loaded. Is the API running on http://localhost:4000?</p>
        <button type="button" className="button" onClick={() => retry()}>
          Try again
        </button>
      </section>
    </main>
  );
}
