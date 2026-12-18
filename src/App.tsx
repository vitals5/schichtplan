import { HouseholdView } from './components/HouseholdView'
import { Layout } from './components/Layout'
import { PlannerView } from './components/PlannerView'
import { PresenceView } from './components/PresenceView'
import { ProfilesView } from './components/ProfilesView'
import { SettingsView } from './components/SettingsView'
import { StatsView } from './components/StatsView'
import { AppProvider, useApp } from './context/AppContext'

function ActiveTabView() {
  const { activeTab } = useApp()

  switch (activeTab) {
    case 'planner':
      return <PlannerView />
    case 'stats':
      return <StatsView />
    case 'profiles':
      return <ProfilesView />
    case 'household':
      return <HouseholdView />
    case 'presence':
      return <PresenceView />
    case 'settings':
      return <SettingsView />
    default:
      return <PlannerView />
  }
}

export default function App() {
  return (
    <AppProvider>
      <Layout>
        <ActiveTabView />
      </Layout>
    </AppProvider>
  )
}
