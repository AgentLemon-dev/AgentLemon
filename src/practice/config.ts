export const practiceMode = import.meta.env?.VITE_PRACTICE === '1'

export const practiceProject = 'agentlemon-practice'

export interface PracticeRelease {
  pull: number
  deployedAt: string
}

interface PracticeFirebase {
  projectId: string
  apiKey: string
  appId: string
}

declare global {
  interface Window {
    practiceFirebase?: PracticeFirebase
    practiceRelease?: PracticeRelease
  }
}
