import { lazy, Suspense, useEffect, useReducer, useState } from 'react'
import { MissionView } from './game/MissionView'
import { getMissionView, missionReducer, newMission } from './game/mission'

const Workshop = lazy(() => import('./ui/App').then(module => ({ default: module.App })))
const MISSION_PROMPT = '做一个月下潮汐观测亭。用一个滑杆退潮，依次露出海星、珊瑚和黄铜罗盘，画面上的灯光也随潮水变化。'

function inWorkshop() {
  return new URLSearchParams(window.location.search).get('view') === 'forge'
}

export function Entry() {
  const [mission, dispatch] = useReducer(missionReducer, undefined, newMission)
  const [workshop, setWorkshop] = useState(inWorkshop)
  const [hasOpenedWorkshop, setHasOpenedWorkshop] = useState(inWorkshop)
  const [seed, setSeed] = useState('')
  const view = getMissionView(mission)

  useEffect(() => {
    function onHistory() {
      const destination = inWorkshop()
      setWorkshop(destination)
      if (destination) setHasOpenedWorkshop(true)
    }
    window.addEventListener('popstate', onHistory)
    return () => window.removeEventListener('popstate', onHistory)
  }, [])

  function navigate(destination: boolean) {
    const url = new URL(window.location.href)
    if (destination) {
      if (!hasOpenedWorkshop && view.mode === 'complete') setSeed(MISSION_PROMPT)
      url.searchParams.set('view', 'forge')
      setHasOpenedWorkshop(true)
    } else {
      url.searchParams.delete('view')
    }
    url.hash = ''
    window.history.pushState(null, '', url)
    setWorkshop(destination)
    window.scrollTo(0, 0)
  }

  return (
    <>
      {!workshop ? (
        <MissionView
          {...view}
          readyToAdvance={(mission.stage === 'tidepool' && mission.clueFound) || (mission.stage === 'compass' && mission.compassRetrieved)}
          hotspot={view.hotspot ? { ...view.hotspot, x: view.hotspot.x * 100, y: view.hotspot.y * 100 } : undefined}
          onValue={value => dispatch({ type: 'value', value })}
          onAction={() => dispatch({ type: 'action' })}
          onHotspot={() => dispatch({ type: 'hotspot' })}
          onForge={() => navigate(true)}
        />
      ) : null}
      {hasOpenedWorkshop ? (
        <div hidden={!workshop}>
          <Suspense fallback={<p role="status">正在打开铸造台…</p>}>
            <Workshop initialPrompt={seed} onPlay={() => navigate(false)} />
          </Suspense>
        </div>
      ) : null}
    </>
  )
}
