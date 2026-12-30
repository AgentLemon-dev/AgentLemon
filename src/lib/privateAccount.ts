import { COMPANY_OFF_TEXT } from './memberRules'

export const PUBLIC_OFF = 'Off while your account is private.'

/**
 * The visibility choices with the unavailable ones marked: Public for a private
 * account, and whatever the person's company switched off.
 */
export function choicesFor<T extends { value: string; line: string }>(
  choices: readonly T[],
  isPrivate: boolean,
  companyOff: readonly string[] = [],
): (T & { disabled: boolean })[] {
  return choices.map((choice) => {
    const byCompany = companyOff.includes(choice.value)
    const disabled = byCompany || (isPrivate && choice.value === 'public')
    return {
      ...choice,
      line: byCompany ? COMPANY_OFF_TEXT : disabled ? PUBLIC_OFF : choice.line,
      disabled,
    }
  })
}
