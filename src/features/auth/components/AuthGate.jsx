import { useAuth, useUser } from "@clerk/react";
import { useConvexAuth } from "convex/react";
import SignInPage from "../pages/SignInPage";

export default function AuthGate({ children }) {
  const { isLoaded, isSignedIn } = useAuth();
  const { user } = useUser();
  const { isLoading: convexAuthLoading } = useConvexAuth();

  if (!isLoaded) {
    return (
      <main className="ff-auth-page">
        <div className="ff-card" style={{ padding: 24, maxWidth: 360 }}>
          <div style={{ fontWeight: 600 }}>Loading your workspace…</div>
          <p style={{ margin: "6px 0 0", color: "var(--text-secondary)" }}>
            Restoring your session and local cache.
          </p>
        </div>
      </main>
    );
  }

  if (!isSignedIn) {
    return <SignInPage />;
  }

  // Note: If offline while already signed in with Clerk cached session,
  // allow local-first cached workspace to open rather than blocking forever.
  const offlineBypass =
    typeof navigator !== "undefined" && !navigator.onLine;

  if (convexAuthLoading && !offlineBypass) {
    return (
      <main className="ff-auth-page">
        <div className="ff-card" style={{ padding: 24, maxWidth: 360 }}>
          <div style={{ fontWeight: 600 }}>Connecting StateSync…</div>
          <p style={{ margin: "6px 0 0", color: "var(--text-secondary)" }}>
            Verifying authenticated Convex session for{" "}
            {user?.primaryEmailAddress?.emailAddress || "your account"}.
          </p>
        </div>
      </main>
    );
  }

  return children;
}
