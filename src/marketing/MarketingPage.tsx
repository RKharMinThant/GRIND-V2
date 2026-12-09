import { useLayoutEffect } from 'react'
import { Link } from 'react-router-dom'
import { DEVELOPER_NAME, DEVELOPER_URL } from '../lib/brand'
import { useTheme } from '../hooks/useTheme'
import { Logo } from '../components/brand/Logo'
import { MarketingNav } from './MarketingNav'
import { PhoneScreen } from './ProductFrames'
import { Statement } from './Statement'
import './marketing.css'

/** The one main action: same words in the nav, the hero and the close. */
const PRIMARY = 'Start your journal'

const STATEMENT = [
  {
    text: 'Every morning GRIND reads your week, your last sessions and, with Fitbit connected, your sleep and recovery. Then it makes one call: ',
  },
  { text: 'train hard, train, go easy or rest.', strong: true },
]

function setMeta(name: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.name = name
    document.head.appendChild(el)
  }
  el.content = content
  return el
}

/** Rows of plain facts: label and one line, hairlines between. */
function FactRows({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return (
    <dl className="mkt-facts">
      {rows.map(([k, v]) => (
        <div key={k} className="mkt-fact">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export function MarketingPage() {
  const { preference, resolved, toggleLightDark } = useTheme()

  // The page renders straight into #root as nav, main and footer, so the scope class sits on <body>.
  // Also: the page kind for the design checks, and the hero's one entrance on load.
  useLayoutEffect(() => {
    const html = document.documentElement
    document.body.classList.add('marketing')
    html.dataset.type = 'software'
    // The page's 12-column grid uses a 24px gutter (the app's --gutter is 16px)
    html.style.setProperty('--gutter', '24px')
    const metas = [setMeta('page-type', 'software'), setMeta('site-kind', 'software')]
    html.classList.add('m-enter')
    const t = window.setTimeout(() => html.classList.add('m-enter-done'), 900)
    return () => {
      window.clearTimeout(t)
      document.body.classList.remove('marketing')
      html.classList.remove('m-enter', 'm-enter-done')
      delete html.dataset.type
      html.style.removeProperty('--gutter')
      metas.forEach((m) => m.remove())
    }
  }, [])

  return (
    <>
      <a className="mkt-skip" href="#main">
        Skip to content
      </a>
      <MarketingNav
        resolved={resolved}
        preference={preference}
        onThemeCycle={toggleLightDark}
        primaryLabel={PRIMARY}
      />

      <main id="main">
        <section id="top" className="hero mkt-section mkt-hero" data-enter aria-labelledby="hero-title">
          <div className="wrap mkt-wrap">
            <div className="hero-text mkt-split">
              <div className="mkt-copy">
                <h1 id="hero-title" className="mkt-h1">
                  A workout journal for people who lift
                </h1>
                <p className="mkt-lead">
                  Log every set as you train, watch each lift climb over months, and count calories and
                  protein in the same app.
                </p>
                <div className="mkt-actions">
                  <Link to="/app" className="mkt-btn mkt-btn--primary">
                    {PRIMARY}
                  </Link>
                  <a href="#log" className="mkt-link">
                    <span>See a live session</span>
                  </a>
                </div>
                <p className="mkt-note">Free on iPhone, Android and desktop, right in the browser.</p>
              </div>
              <div className="mkt-visual" data-enter-media>
                <PhoneScreen
                  screen="home"
                  theme={resolved}
                  priority
                  alt="The Today screen: today's call reads Done for today beside activity rings, with this week's sessions, streak and calories below."
                />
              </div>
            </div>
          </div>
        </section>

        <section id="log" className="mkt-section mkt-section--alt" aria-labelledby="log-title">
          <span id="features" className="mkt-anchor" aria-hidden />
          <div className="wrap mkt-wrap mkt-split">
            <div className="mkt-copy">
              <h2 id="log-title" className="mkt-h2">
                Live workout sessions, set by set
              </h2>
              <p className="mkt-lead">
                Each set shows what you did last time. Hit every rep and GRIND suggests the next weight, then
                starts the rest timer when you tick the set.
              </p>
              <FactRows
                rows={[
                  ['Last time', 'Beside every set, weight and reps'],
                  ['Rest timer', 'Stays right after you lock the phone'],
                  ['Quick log', 'For a session you already finished'],
                ]}
              />
            </div>
            <div className="mkt-visual">
              <PhoneScreen
                screen="session"
                theme={resolved}
                alt="A live Push day session: bench press at 92.5 kg for four sets, two ticked, last time's numbers beside each set and a 1:19 rest timer running."
              />
            </div>
          </div>
        </section>

        <section id="progress" className="mkt-section" aria-labelledby="progress-title">
          <div className="wrap mkt-wrap mkt-split">
            <div className="mkt-copy">
              <h2 id="progress-title" className="mkt-h2">
                Workout trends for every lift
              </h2>
              <p className="mkt-lead">
                See your best set for each lift over four weeks, a year or all time. A new best is marked as a
                PR on its own.
              </p>
              <FactRows
                rows={[
                  ['Strength', 'Best set and estimated max per lift'],
                  ['Consistency', 'Sessions a week against your goal'],
                  ['Body', 'Weight, sleep and heart rate from Fitbit'],
                ]}
              />
            </div>
            <div className="mkt-visual">
              <PhoneScreen
                screen="trends"
                theme={resolved}
                alt="Trends over 3 months: Romanian deadlift up 26 kg, lat pulldown up 14 kg and bench press up 13 kg, each with a line chart."
              />
            </div>
          </div>
        </section>

        <section
          id="today"
          className="mkt-section mkt-section--alt mkt-statement"
          aria-labelledby="today-title"
        >
          <div className="wrap mkt-wrap">
            <h2 id="today-title" className="mkt-kicker">
              Today’s call
            </h2>
            <Statement parts={STATEMENT} />
          </div>
        </section>

        <section id="fuel" className="mkt-section" aria-labelledby="fuel-title">
          <div className="wrap mkt-wrap mkt-split">
            <div className="mkt-copy">
              <h2 id="fuel-title" className="mkt-h2">
                A food journal that reads photos
              </h2>
              <p className="mkt-lead">
                Photograph a meal and Gemini lists what is on the plate, with calories and macros for each
                item. Packaged food scans by barcode.
              </p>
              <FactRows
                rows={[
                  ['Photo scan', 'Uses your own free Gemini API key'],
                  ['Barcode', 'Pulls the label in one scan'],
                  ['Targets', 'Calories, protein, carbs, fat and fiber'],
                ]}
              />
            </div>
            <div className="mkt-visual">
              <PhoneScreen
                screen="food"
                theme={resolved}
                alt="The Fuel screen: 1,280 calories left of a 2,450 target, with protein, carbs, fat and fiber bars and the last seven days below."
              />
            </div>
          </div>
        </section>

        <section id="share" className="mkt-section mkt-section--alt" aria-labelledby="share-title">
          <div className="wrap mkt-wrap mkt-stack">
            <div className="mkt-head">
              <h2 id="share-title" className="mkt-h2">
                Share cards for workouts and PRs
              </h2>
              <p className="mkt-lead">
                Turn a session, a new best or your week into a card sized for a story or a post. You pick what
                it shows.
              </p>
            </div>
            <ul className="mkt-cards">
              <li>
                <img
                  src="/marketing/card-workout.webp"
                  width={720}
                  height={900}
                  loading="lazy"
                  decoding="async"
                  alt="Workout card: Leg Day, 1 hour 20 minutes, 138 bpm average heart rate, 612 kcal, 140 g protein, 7-day streak."
                />
              </li>
              <li>
                <img
                  src="/marketing/card-pr.webp"
                  width={720}
                  height={900}
                  loading="lazy"
                  decoding="async"
                  alt="PR card: new best on bench press, 90 kg for 8 reps, 2.5 kg more estimated one-rep max than last time."
                />
              </li>
              <li>
                <img
                  src="/marketing/card-week.webp"
                  width={720}
                  height={900}
                  loading="lazy"
                  decoding="async"
                  alt="Week card: 3 sessions, 14,257 kg lifted, 8 PRs, 2,233 kcal and 125 g protein a day."
                />
              </li>
            </ul>
          </div>
        </section>

        <section id="privacy" className="mkt-section" aria-labelledby="privacy-title">
          <div className="wrap mkt-wrap mkt-split">
            <div className="mkt-copy">
              <h2 id="privacy-title" className="mkt-h2">
                Your journal stays private
              </h2>
              <p className="mkt-lead">
                There is no feed, no followers and no public profile. A card leaves the app only when you
                share it.
              </p>
              <FactRows
                rows={[
                  ['Database', 'Row-level security: only your account reads your rows'],
                  ['Photos', 'Stored in a private bucket, scoped to you'],
                  ['Fitbit', 'Off until you connect it'],
                  ['Food scans', 'Sent to Gemini with your key, only when you scan'],
                ]}
              />
              <a href="/privacy-policy.html" className="mkt-link mkt-after-rows">
                <span>Read the privacy policy</span>
              </a>
            </div>
            <div className="mkt-visual">
              <PhoneScreen
                screen="settings"
                theme={resolved}
                alt="The Me screen: profile details used only for GRIND Age, food targets, and a meal scanning section that uses your own Gemini key."
              />
            </div>
          </div>
        </section>
      </main>

      <footer className="closing mkt-closing" aria-labelledby="close-title">
        <div className="wrap mkt-wrap mkt-closing-inner">
          <div className="mkt-closing-main">
            <Logo height={160} title="" className="mkt-closing-word" />
            <h2 id="close-title" className="mkt-h2">
              Free training journal for your phone
            </h2>
            <p className="mkt-lead">Open it in Safari or Chrome and add it to your Home Screen.</p>
            <Link to="/app" className="mkt-btn mkt-btn--primary mkt-closing-cta">
              {PRIMARY}
            </Link>
          </div>
          <div className="mkt-legal">
            <nav className="mkt-legal-links" aria-label="Legal">
              <a href="/privacy-policy.html">Privacy policy</a>
              <a href="/tncs.html">Terms</a>
            </nav>
            <p className="mkt-legal-credit">
              © {new Date().getFullYear()} GRIND. Made by{' '}
              <a href={DEVELOPER_URL} target="_blank" rel="noopener noreferrer">
                {DEVELOPER_NAME}
              </a>
            </p>
          </div>
        </div>
      </footer>
    </>
  )
}
