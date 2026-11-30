import { UserNameSchema } from "@monkeytype/schemas/users";
import { createForm } from "@tanstack/solid-form";
import {
  getAdditionalUserInfo,
  sendEmailVerification,
  updateProfile,
  UserCredential,
} from "firebase/auth";
import { Show } from "solid-js";

import Ape from "../../ape";
import { dispatchAuthStateChanged, loadUser, signOut } from "../../auth";
import { isSsoAuth, isSsoCredential } from "../../binolabs-sso";
import { resetIgnoreAuthCallback, setUserState } from "../../firebase";
import {
  getGoogleSignUpUser,
  setGoogleSignUpUser,
} from "../../states/google-sign-up";
import { hideLoaderBar, showLoaderBar } from "../../states/loader-bar";
import { hideModal, ModalId } from "../../states/modals";
import {
  showErrorNotification,
  showNoticeNotification,
  showSuccessNotification,
} from "../../states/notifications";
import { remoteValidationForm } from "../../utils/remote-validation";
import { AnimatedModal } from "../common/AnimatedModal";
import { Captcha } from "../ui/form/Captcha";
import { InputField } from "../ui/form/InputField";
import { SubmitButton } from "../ui/form/SubmitButton";
import { allFieldsMandatory, fromSchema } from "../ui/form/utils";

const modalId: ModalId = "GoogleSignup";

// binolabs: SSO sign-ups have no Firebase user and no reCAPTCHA (the backend
// skips the check; RBAC membership already gates who gets here).
const SSO_CAPTCHA = "binolabs-sso";

function isNewUser(credential: UserCredential): boolean {
  if (isSsoCredential(credential)) return true;
  return getAdditionalUserInfo(credential)?.isNewUser === true;
}

export function GoogleSignupModal() {
  const form = createForm(() => ({
    defaultValues: {
      username: "",
      captcha: "",
    },
    onSubmit: async ({ value }) => apply(value),
    onSubmitInvalid: () => {
      showNoticeNotification("Please fill in all fields");
    },
    validators: {
      // evaluated per change: the modal can be created before SSO is known
      onChange: ({ value }) =>
        allFieldsMandatory<typeof value>()({
          value: isSsoAuth() ? { ...value, captcha: SSO_CAPTCHA } : value,
        }),
    },
  }));

  return (
    <AnimatedModal
      id={modalId}
      title="Account name"
      mode="dialog"
      afterHide={() => void afterHide()}
    >
      <p>Please enter a username before continuing</p>
      <form
        class="flex flex-col justify-center gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void form.handleSubmit();
        }}
      >
        <form.Field
          name="username"
          validators={{
            onChange: fromSchema(UserNameSchema),
            onChangeAsyncDebounceMs: 1000,
            onChangeAsync: remoteValidationForm(
              async (name: string) =>
                Ape.users.getNameAvailability({ params: { name } }),
              { check: (data) => data.available || "Name not available" },
            ),
          }}
          children={(field) => (
            <InputField field={field} placeholder="username" type="input" />
          )}
        />
        <Show when={!isSsoAuth()}>
          <form.Field
            name="captcha"
            children={(field) => (
              <Captcha
                field={field}
                class="flex w-full flex-row justify-center"
              />
            )}
          />
        </Show>

        <SubmitButton form={form} text="continue" />
      </form>
    </AnimatedModal>
  );
}

async function afterHide(): Promise<void> {
  resetIgnoreAuthCallback();
  const signedInUser = getGoogleSignUpUser();
  if (signedInUser !== undefined) {
    showNoticeNotification("Sign up process cancelled", {
      durationMs: 5000,
    });
    if (isNewUser(signedInUser)) {
      await Ape.users.delete();
      await signedInUser?.user.delete().catch(() => {
        //user might be deleted already by the server
      });
    }
    signOut();
    setGoogleSignUpUser(undefined);
  }
}
async function apply(options: {
  username: string;
  captcha: string;
}): Promise<void> {
  const { username: name } = options;
  const captcha = isSsoAuth() ? SSO_CAPTCHA : options.captcha;
  const signedInUser = getGoogleSignUpUser();
  if (!signedInUser) {
    showErrorNotification(
      "Missing user credential. Please close the popup and try again.",
    );
    return;
  }
  if (!captcha) {
    showNoticeNotification("Please complete the captcha");
    return;
  }

  showLoaderBar();
  try {
    if (name.length === 0) throw new Error("Name cannot be empty");
    const response = await Ape.users.create({ body: { name, captcha } });
    if (response.status !== 200) {
      throw new Error(`Failed to create user: ${response.body.message}`);
    }

    setUserState(signedInUser.user);
    if (!isSsoCredential(signedInUser)) {
      await updateProfile(signedInUser.user, { displayName: name });
      await sendEmailVerification(signedInUser.user);
    }
    showSuccessNotification("Account created");
    await loadUser(signedInUser.user);
    dispatchAuthStateChanged(signedInUser.user, Promise.resolve());
    setGoogleSignUpUser(undefined);
  } catch (e) {
    console.log(e);
    showErrorNotification("Failed to sign in with Google", { error: e });
    if (isNewUser(signedInUser)) {
      await Ape.users.delete();
      await signedInUser?.user.delete().catch(() => {
        //user might be deleted already by the server
      });
    }
    signOut();
    setGoogleSignUpUser(undefined);
  } finally {
    hideLoaderBar();
    hideModal(modalId);
  }
}
