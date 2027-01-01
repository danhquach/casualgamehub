import type { InputHTMLAttributes } from 'react';
import { MAX_PASSWORD_LENGTH, roomPasswordSchema } from '@hub/protocol';

interface Props extends Pick<InputHTMLAttributes<HTMLInputElement>, 'autoFocus' | 'required'> {
  label: string;
}

/**
 * For the password of a room. Friends tell it each other, so it can be read while typing. And it
 * is not one that a browser should save.
 */
export function PasswordField({ label, ...input }: Props) {
  return (
    <label className="field">
      {label}
      <input
        name="password"
        maxLength={MAX_PASSWORD_LENGTH}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        pattern=".*[^\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}].*"
        title="Something that can be seen"
        {...input}
      />
    </label>
  );
}

/** What was typed in the form, or null for nothing. */
export function typedPassword(form: HTMLFormElement): string | null {
  return roomPasswordSchema.safeParse(new FormData(form).get('password')).data ?? null;
}
