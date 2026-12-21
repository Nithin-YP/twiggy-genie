import Link from "next/link";

export default function HomePage() {
  return (
    <main className="page">
      <div className="container">
        <section className="hero">
          <span className="hero-eyebrow">Food ordering by chat</span>
          <h1 className="hero-title">
            Tell Genie what you crave. <span className="accent">It finds food that fits you.</span>
          </h1>
          <p className="hero-sub">
            Twiggy Genie orders from a dataset of 120 restaurants and 3000 dishes. Your diet, allergens,
            city and budget are checked in code before anything reaches your cart or gets placed — and
            order tracking in this app is simulated, so you can watch a delivery play out without a real courier.
          </p>
          <div className="hero-ctas">
            <Link href="/chat" className="btn btn-primary btn-large">
              Start with Genie
            </Link>
            <Link href="/browse" className="btn btn-ghost btn-large">
              Browse restaurants
            </Link>
          </div>
          <div className="hero-stats" aria-label="Dataset highlights">
            <div className="stat-pill">
              <strong>120</strong>
              <span>restaurants</span>
            </div>
            <div className="stat-pill">
              <strong>3,000</strong>
              <span>dishes across 6 cities</span>
            </div>
            <div className="stat-pill">
              <strong>₹2,000</strong>
              <span>above this, Genie asks twice</span>
            </div>
            <div className="stat-pill">
              <strong>Simulated</strong>
              <span>tracking, no real delivery</span>
            </div>
          </div>
        </section>

        <h2 className="section-title">Why order this way?</h2>
        <p className="section-sub">A chat assistant does the searching and comparing. The rules that keep you safe never live in the chat — they run in code.</p>
        <div className="grid-3">
          <article className="card feature-card">
            <div className="feature-icon" aria-hidden="true">01</div>
            <h3>Order by chat</h3>
            <p className="muted mb-0">
              Say “something spicy under 300 that arrives in 30 minutes, no peanuts” and Genie searches
              compliant dishes, shows you options, builds the cart and previews the exact total.
            </p>
          </article>
          <article className="card feature-card">
            <div className="feature-icon" aria-hidden="true">02</div>
            <h3>MCP tools for assistants</h3>
            <p className="muted mb-0">
              The same guarded tools are exposed over MCP for external assistants — search, cart and
              ordering tools that refuse non-compliant dishes instead of taking the model at its word.
            </p>
          </article>
          <article className="card feature-card">
            <div className="feature-icon" aria-hidden="true">03</div>
            <h3>Guardrails in code</h3>
            <p className="muted mb-0">
              Diet, allergen and budget checks run server-side on every cart add, preview and placement.
              Dishes that conflict with your profile are blocked, whatever the chat suggests.
            </p>
          </article>
        </div>

        <h2 className="section-title">How it works</h2>
        <p className="section-sub">Four steps from craving to (simulated) doorstep.</p>
        <div className="steps">
          <article className="step-card">
            <div className="step-num">1</div>
            <h3>Set your profile</h3>
            <p>City, diet, allergens and budget. Genie treats these as hard rules, not preferences.</p>
          </article>
          <article className="step-card">
            <div className="step-num">2</div>
            <h3>Chat your order</h3>
            <p>Describe what you want. Genie searches the dataset and only offers dishes that pass your guardrails.</p>
          </article>
          <article className="step-card">
            <div className="step-num">3</div>
            <h3>Confirm the total</h3>
            <p>You preview the exact total and confirm explicitly. Over ₹2,000, you are asked a second time.</p>
          </article>
          <article className="step-card">
            <div className="step-num">4</div>
            <h3>Track it live</h3>
            <p>Watch the order move from Placed to Delivered. Tracking is simulated — no real courier, ever.</p>
          </article>
        </div>

        <div className="note-box mt-24">
          <strong>No account yet?</strong> Create one with your city, diet and budget and Genie will only ever
          suggest food that fits. You can also{" "}
          <Link href="/browse">browse the restaurants</Link> yourself — non-compliant dishes are marked and cannot be added.
        </div>
      </div>
    </main>
  );
}
