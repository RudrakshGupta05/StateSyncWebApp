import { SignIn } from "@clerk/react";
import { IconCheck } from "../../../shared/ui/Icons";

export default function SignInPage() {
  return (
    <main className="ff-auth-page">
      <div className="ff-auth-container">
        <section className="ff-auth-copy">
          <div className="ff-row">
            <span className="ff-brand-mark" aria-hidden="true">
              F
            </span>
            <strong style={{ fontSize: 16 }}>FormFlow</strong>
          </div>
          <h1>Forms that pick up exactly where you left off.</h1>
          <p>
            Build multi-section forms and collect responses with local-first
            IndexedDB persistence, offline queueing, and cross-device StateSync
            via Convex.
          </p>
          <ul className="ff-auth-highlights">
            <li>
              <IconCheck /> Local-first saves even when your connection drops
            </li>
            <li>
              <IconCheck /> Automatic resume across tabs, refreshes, and devices
            </li>
            <li>
              <IconCheck /> Explicit conflict resolution without silent overwrites
            </li>
          </ul>
        </section>

        <section aria-label="Sign in">
          <SignIn routing="hash" />
        </section>
      </div>
    </main>
  );
}

