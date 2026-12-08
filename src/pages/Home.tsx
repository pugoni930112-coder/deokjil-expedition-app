import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import '../App.css'
import './Home.css'

const menuItems = [
  { to: '/records', icon: '✧', title: '원정 기록', note: '함께한 순간들', className: 'bubble-records' },
  { to: '/map', icon: '⌖', title: '맛집 지도', note: '도경수의 발자취', className: 'bubble-map' },
  { to: '/community', icon: '♡', title: '정보 공유', note: '팬들의 이야기', className: 'bubble-community' },
  { to: '/market/photocards', icon: '▣', title: '포카 교환', note: '마음을 나눠요', className: 'bubble-photocards' },
  { to: '/market/goods', icon: '✦', title: '굿즈 판매', note: '소장품 둘러보기', className: 'bubble-goods' },
]

function clamp(value: number) {
  return Math.min(1, Math.max(0, value))
}

function Home() {
  const journeyRef = useRef<HTMLElement>(null)
  const concertVideoRef = useRef<HTMLVideoElement>(null)
  const [areBubblesVisible, setAreBubblesVisible] = useState(false)
  const [isDoorKnocking, setIsDoorKnocking] = useState(false)
  const [isConcertVisible, setIsConcertVisible] = useState(false)
  const [isConcertVideoMuted, setIsConcertVideoMuted] = useState(true)

  useEffect(() => {
    let frame = 0
    const updateScrollScene = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const journey = journeyRef.current
        if (!journey) return

        const distance = Math.max(1, journey.offsetHeight - window.innerHeight)
        const progress = clamp(-journey.getBoundingClientRect().top / distance)
        const doorOpen = clamp((progress - 0.06) / 0.34)
        const cameraDive = clamp((progress - 0.27) / 0.5)
        const concertScreenScale = 1 - cameraDive * 0.565
        const menuReveal = clamp((progress - 0.61) / 0.24)
        const doorKnocking = progress > 0.004 && progress < 0.065
        const concertVisible = doorOpen > 0.01

        journey.style.setProperty('--scroll-progress', progress.toFixed(3))
        journey.style.setProperty('--door-left-angle', `${(-116 * doorOpen).toFixed(2)}deg`)
        journey.style.setProperty('--door-right-angle', `${(116 * doorOpen).toFixed(2)}deg`)
        journey.style.setProperty('--camera-zoom', (1 + cameraDive * 1.65).toFixed(3))
        journey.style.setProperty('--concert-screen-scale', concertScreenScale.toFixed(3))
        journey.style.setProperty('--room-reveal', doorOpen.toFixed(3))
        journey.style.setProperty('--back-character-alpha', (1 - doorOpen).toFixed(3))
        journey.style.setProperty('--back-character-scale', (1 - progress * 0.16).toFixed(3))
        journey.style.setProperty('--intro-alpha', (1 - cameraDive).toFixed(3))
        journey.style.setProperty('--intro-offset-y', `${(-progress * 45).toFixed(1)}px`)
        journey.style.setProperty('--menu-progress', menuReveal.toFixed(3))
        journey.style.setProperty('--bubble-offset-y', `${((1 - menuReveal) * 30).toFixed(1)}px`)
        journey.style.setProperty('--bubble-scale', (0.82 + menuReveal * 0.18).toFixed(3))
        setIsDoorKnocking((knocking) => knocking !== doorKnocking ? doorKnocking : knocking)
        setIsConcertVisible((visible) => visible !== concertVisible ? concertVisible : visible)
        setAreBubblesVisible((visible) => visible !== (menuReveal > 0.04) ? menuReveal > 0.04 : visible)
      })
    }

    updateScrollScene()
    window.addEventListener('scroll', updateScrollScene, { passive: true })
    window.addEventListener('resize', updateScrollScene)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', updateScrollScene)
      window.removeEventListener('resize', updateScrollScene)
    }
  }, [])

  useEffect(() => {
    const video = concertVideoRef.current
    if (!video) return
    if (isConcertVisible) {
      void video.play().catch(() => undefined)
    } else {
      video.pause()
      video.currentTime = 0
    }
  }, [isConcertVisible])

  useEffect(() => {
    if (concertVideoRef.current) concertVideoRef.current.muted = isConcertVideoMuted
  }, [isConcertVideoMuted])

  return (
    <section className="home-journey" id="home" ref={journeyRef}>
      <div className="journey-sticky" aria-label="스크롤해서 콘서트장으로 들어가 보세요">
        <div className="journey-world">
          <div className="journey-scene">
            <div className="concert-background">
              <div className="concert-glow" />
              <div className="concert-beam concert-beam-left" />
              <div className="concert-beam concert-beam-right" />
              <div className="concert-screen" aria-hidden={!isConcertVisible}>
                <video
                  ref={concertVideoRef}
                  className="concert-screen-video"
                  muted={isConcertVideoMuted}
                  loop
                  playsInline
                  preload="none"
                  aria-label="도경수 팬사인회 영상"
                >
                  <source src={`${import.meta.env.BASE_URL}videos/concert-clip.mp4`} type="video/mp4" />
                </video>
                <button
                  className="concert-video-audio-button"
                  type="button"
                  tabIndex={isConcertVisible ? 0 : -1}
                  onClick={() => setIsConcertVideoMuted((muted) => !muted)}
                  aria-label={isConcertVideoMuted ? '영상 소리 켜기' : '영상 소리 끄기'}
                >
                  {isConcertVideoMuted ? '♪ 소리 켜기' : '♪ 소리 끄기'}
                </button>
              </div>
              <div className="concert-platform" />
              <div className="concert-audience">
                {Array.from({ length: 18 }, (_, index) => (
                  <img
                    key={index}
                    src={`${import.meta.env.BASE_URL}door-doh-kyungsoo-lightstick.png`}
                    alt=""
                    aria-hidden="true"
                  />
                ))}
              </div>
              <span className="concert-scene-caption">우리의 마음이 만나는 곳</span>
            </div>

            <div className={`door-frame${isDoorKnocking ? ' is-knocking' : ''}`}>
              <div className="door-leaf door-leaf-left">
                <span>OUR FAN JOURNEY</span>
                <i />
              </div>
              <div className="door-leaf door-leaf-right">
                <span>DOH KYUNGSOO</span>
                <i />
              </div>
              <div className="door-crest" aria-hidden="true"><span>✦</span></div>
            </div>

            <img
              className="journey-character-back"
              src={`${import.meta.env.BASE_URL}hero-character-back.png`}
              alt=""
            />
          </div>

          <div className="journey-intro">
            <span className="eyebrow">OUR FAN JOURNEY</span>
            <h1>문을 열고<br /><span>그날의 콘서트 속으로</span></h1>
            <p>스크롤을 내려 우리만의 무대에 들어가 보세요.</p>
            <span className="scroll-cue"><i /> SCROLL TO ENTER</span>
          </div>

          <nav className={`concert-bubbles${areBubblesVisible ? ' is-visible' : ''}`} aria-label="덕질 원정대 메뉴">
            {menuItems.map((item) => (
              <Link
                key={item.to}
                className={`concert-bubble ${item.className}`}
                to={item.to}
                tabIndex={areBubblesVisible ? 0 : -1}
                aria-hidden={!areBubblesVisible}
              >
                <span className="bubble-icon">{item.icon}</span>
                <span className="bubble-copy"><strong>{item.title}</strong><small>{item.note}</small></span>
                <span className="bubble-arrow">↗</span>
              </Link>
            ))}
          </nav>

          <span className="journey-progress-label">SCROLL TO DISCOVER</span>
        </div>
      </div>
    </section>
  )
}

export default Home
