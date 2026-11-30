import { JSXElement } from "solid-js";

import { signInWithProvider } from "../../../auth";
import {
  disableLoginPageInputs,
  enableLoginPageInputs,
  getLoginPageInputsEnabled,
} from "../../../states/login";
import { showErrorNotification } from "../../../states/notifications";
import { Button } from "../../common/Button";
import { H3 } from "../../common/Headers";

// binolabs: the only way in is the binolabs SSO (Google via
// auth.binolabs.com). New accounts pick a username right after.
export function SsoLogin(): JSXElement {
  const signIn = async (): Promise<void> => {
    disableLoginPageInputs();
    try {
      const result = await signInWithProvider("google", { rememberMe: true });
      if (!result.success) {
        showErrorNotification(`Failed to sign in: ${result.message}`);
      }
    } finally {
      enableLoginPageInputs();
    }
  };

  return (
    <div class="grid w-full grid-cols-1 justify-center gap-4 sm:w-80">
      <H3 text="login" fa={{ icon: "fa-sign-in-alt" }} class="p-0" />
      <p class="text-sub">
        Sign in with your binolabs account to save results, track personal bests
        and appear on the leaderboards. New here? You will pick a username after
        signing in.
      </p>
      <Button
        fa={{ icon: "fa-google", variant: "brand" }}
        text="sign in with binolabs"
        variant="button"
        onClick={() => void signIn()}
        disabled={!getLoginPageInputsEnabled()}
      />
    </div>
  );
}
