/** The Christmas greeting (renderer/src/Greeting.tsx): shown once, on 24 to 27 December of its year. */
const YEAR = 2026
export const GREETING_KEY = `greeting${YEAR}`
export const greetingDue = (now: Date, seen: boolean): boolean => !seen && now.getFullYear() === YEAR && now.getMonth() === 11 && now.getDate() >= 24 && now.getDate() <= 27
