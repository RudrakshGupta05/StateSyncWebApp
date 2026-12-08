import { ClerkProvider, useAuth } from "@clerk/react";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";

const clerkKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
const convexUrl = import.meta.env.VITE_CONVEX_URL;

if (!clerkKey || !convexUrl) {
  throw new Error(
    "Missing VITE_CLERK_PUBLISHABLE_KEY or VITE_CONVEX_URL in .env.local",
  );
}

const convex = new ConvexReactClient(convexUrl);

export default function Providers({ children }) {
  return (
    <ClerkProvider publishableKey={clerkKey} telemetry={false}>
      <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
        {children}
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}

