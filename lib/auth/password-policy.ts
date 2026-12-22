export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export type PasswordValidation = {
  readonly longEnough: boolean;
  readonly shortEnough: boolean;
  readonly matches: boolean;
  readonly valid: boolean;
};

export function validatePassword(
  password: string,
  confirmation = password,
): PasswordValidation {
  const longEnough = password.length >= PASSWORD_MIN_LENGTH;
  const shortEnough = password.length <= PASSWORD_MAX_LENGTH;
  const matches = password === confirmation;
  return {
    longEnough,
    shortEnough,
    matches,
    valid: longEnough && shortEnough && matches,
  };
}

export function passwordValidationMessage(
  password: string,
  confirmation = password,
): string | null {
  const result = validatePassword(password, confirmation);
  if (!result.longEnough) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters for your password.`;
  }
  if (!result.shortEnough) {
    return `Use no more than ${PASSWORD_MAX_LENGTH} characters for your password.`;
  }
  if (!result.matches) return "Passwords don’t match.";
  return null;
}
