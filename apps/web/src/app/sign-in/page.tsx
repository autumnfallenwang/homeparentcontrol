import { redirect } from "next/navigation";

/**
 * Parents sign in to homeportal now (ADR 0016). An old bookmark lands on
 * Today, whose session gate sends anyone signed out to the portal.
 */
export default function SignInPage() {
  redirect("/");
}
