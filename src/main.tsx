import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource/instrument-serif'
import '@fontsource/cormorant-garamond/500.css'
import './styles.css'
import { DeckScreen } from './app/DeckScreen'
import { HomeScreen } from './app/HomeScreen'
import { JoinScreen } from './app/JoinScreen'
import { loadCloud } from './app/cloud'
import { useRoute } from './app/route'
import { BrainStage } from './stage/BrainStage'
import { useStageGestures } from './stage/useStageGestures'
import { isCloudConfigured } from './sync/config'
import { useSession } from './sync/session'
import { watchViewport } from './viewport'

function App() {
  useStageGestures()
  const route = useRoute((s) => s.route)
  useEffect(() => {
    // Firebase loads in its own chunk after the first paint, and not at all without the VITE_FIREBASE_* settings.
    if (!isCloudConfigured()) {
      useSession.setState({ auth: 'unavailable' })
      return
    }
    let stop = () => {}
    let stopped = false
    void loadCloud().then(({ startSession }) => {
      if (!stopped) stop = startSession()
    })
    return () => {
      stopped = true
      stop()
    }
  }, [])
  return (
    <>
      {/* Hidden behind the home screen's rocket, so it loads but does not draw until a deck opens. */}
      <BrainStage paused={route.name !== 'deck'} />
      {route.name === 'deck' ? (
        <DeckScreen key={route.deckId} deckId={route.deckId} view={route.view} />
      ) : route.name === 'join' ? (
        <JoinScreen invite={route.invite} />
      ) : (
        <HomeScreen />
      )}
    </>
  )
}

// Before the first render, so text is drawn at the right size from the first frame.
watchViewport()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
