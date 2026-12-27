import Link from "next/link";
import { Icon } from "@/components/Icons";

export default function NotFound() {
  return (
    <main id="main" className="page">
      <div className="container-narrow">
        <div className="not-found">
          <span className="not-found-code">404</span>
          <h1>We couldn&apos;t find that page</h1>
          <p>
            The link may be outdated, or the restaurant may have been removed. Try browsing the full
            list instead.
          </p>
          <div className="row-gap center-row">
            <Link href="/browse" className="btn btn-primary">
              Browse restaurants
            </Link>
            <Link href="/" className="btn btn-ghost">
              Back to home <Icon name="arrow-right" size={16} />
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
