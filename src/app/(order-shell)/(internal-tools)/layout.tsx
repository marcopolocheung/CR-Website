import ImportResumeTransition from '@/components/internal/ImportResumeTransition'
import { AssistantScheduleProvider } from '@/components/internal/AssistantSchedule'
import CashCopyTransition from '@/components/internal/CashCopyTransition'
import ManagerSession from '@/components/internal/ManagerSession'
import WorkspaceHost from '@/components/internal/WorkspaceHost'
import NavigationProtection from '@/components/internal/NavigationProtection'
import InternalLanguage from '@/components/internal/InternalLanguage'
import InternalShell from '@/components/internal/InternalShell'
import { ShellTaskProvider } from '@/components/internal/ShellTask'
import { internalThemeClassName } from '@/components/internal/ui/Theme'

export default function InternalToolsLayout({ children }: { children: React.ReactNode }) {
  return <InternalLanguage banner={false}><NavigationProtection><ManagerSession><ShellTaskProvider>
    <CashCopyTransition><ImportResumeTransition><AssistantScheduleProvider><InternalShell themeClassName={internalThemeClassName}><WorkspaceHost>{children}</WorkspaceHost></InternalShell></AssistantScheduleProvider></ImportResumeTransition></CashCopyTransition>
  </ShellTaskProvider></ManagerSession></NavigationProtection></InternalLanguage>
}
