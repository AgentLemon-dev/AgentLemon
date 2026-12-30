export const PUBLIC_OFF = 'Off while your account is private.'

/** The visibility choices with Public marked unavailable for a private account. */
export function choicesFor<T extends { value: string; line: string }>(
  choices: readonly T[],
  isPrivate: boolean,
): (T & { disabled: boolean })[] {
  return choices.map((choice) => {
    const disabled = isPrivate && choice.value === 'public'
    return { ...choice, line: disabled ? PUBLIC_OFF : choice.line, disabled }
  })
}
