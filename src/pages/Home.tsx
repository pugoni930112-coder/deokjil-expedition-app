
import '../App.css'
import { Link } from 'react-router-dom'
import { useState } from 'react'
import './Home.css'

function Home() {
  const [isConcertOpen, setIsConcertOpen] = useState(false)

  return (
    <>
      {/* HERO */}
      <section className={`hero hero-diary${isConcertOpen ? ' is-open' : ''}`} id="home">
        <div className="hero-content hero-diary-content">
          <span className="eyebrow">OUR FAN JOURNEY</span>

          <h1>
            다이어리 문을 열면
            <br />
            <span>그날의 콘서트가 펼쳐져요</span>
          </h1>

          <p>
            도경수와 함께했던 순간을 한 페이지에 담았어요.
            <br />
            문을 열어 우리만의 무대를 만나 보세요.
          </p>

          <button
            type="button"
            className="hero-button diary-toggle"
            aria-expanded={isConcertOpen}
            aria-controls="diary-concert-scene"
            onClick={() => setIsConcertOpen((open) => !open)}
          >
            {isConcertOpen ? '문 닫기' : '다이어리 문 열기'} <span>{isConcertOpen ? '←' : '✦'}</span>
          </button>
          <Link to="/records" className="diary-record-link">나의 원정 기록 보기 <span>↗</span></Link>
        </div>

        <div className="diary-visual" id="diary-concert-scene" aria-label="다이어리 문을 열어 콘서트 장면 보기">
          <div className="concert-room" aria-hidden={!isConcertOpen}>
            <div className="room-topline"><span>DIARY NO. 01</span><span>OUR DEAREST MOMENT</span></div>
            <div className="concert-stage">
              <span className="stage-beam stage-beam-left" />
              <span className="stage-beam stage-beam-right" />
              <div className="stage-screen">
                <span className="stage-kicker">A NIGHT TO REMEMBER</span>
                <strong>도경수</strong>
                <span className="stage-title">CONCERT</span>
                <img className="stage-performer" src={`${import.meta.env.BASE_URL}hero-character.png`} alt="무대 위에서 노래하는 도경수 캐릭터" />
              </div>
              <div className="stage-platform" />
              <div className="concert-crowd" aria-hidden="true">
                {Array.from({ length: 32 }, (_, index) => <i key={index} />)}
              </div>
              <span className="stage-caption">언젠가 다시 펼쳐 볼 오늘의 장면</span>
            </div>
          </div>
          <div className="diary-frame">
            <div className="diary-door diary-door-left"><span>OUR FAN JOURNEY</span><i /></div>
            <div className="diary-door diary-door-right"><span>DOH KYUNGSOO</span><i /></div>
          </div>
          <img
            className="diary-character-back"
            src={`${import.meta.env.BASE_URL}hero-character-back.png`}
            alt="다이어리 앞에 선 캐릭터의 뒷모습"
          />
          <span className="diary-visual-hint">{isConcertOpen ? '오늘의 무대가 열렸어요' : '문을 열어 보세요'}</span>
        </div>
      </section>

      {/* MENU */}
      <section className="welcome" id="records">
        <span className="section-label">EXPEDITION MENU</span>
        <h2>우리의 덕질 원정대</h2>
        <p>좋아하는 마음을 기록하고 함께 나누는 공간</p>

        <div className="menu-grid">
          <Link className="menu-card" to="/records">
            <span className="card-icon">▣</span>
            <span className="card-number">01</span>
            <h3>원정 기록</h3>
            <p>콘서트, 무대인사, 팝업스토어<br />우리의 소중한 순간들</p>
            <span className="card-arrow">↗</span>
          </Link>

          <Link className="menu-card" to="/map">
            <span className="card-icon">⌖</span>
            <span className="card-number">02</span>
            <h3>도경수 맛집 지도</h3>
            <p>함께 가고 싶은 맛집과<br />덕질 코스를 찾아봐요</p>
            <span className="card-arrow">↗</span>
          </Link>

          <Link className="menu-card" to="/community">
            <span className="card-icon">▱</span>
            <span className="card-number">03</span>
            <h3>정보 공유</h3>
            <p>팬들끼리 나누는 소식과<br />유용한 정보들</p>
            <span className="card-arrow">↗</span>
          </Link>

          <Link className="menu-card" to="/market/photocards">
            <span className="card-icon">▣</span>
            <span className="card-number">04</span>
            <h3>포카 교환</h3>
            <p>찾는 포카와 보유한 포카를<br />서로 교환해요</p>
            <span className="card-arrow">↗</span>
          </Link>

          <Link className="menu-card" to="/market/goods">
            <span className="card-icon">✧</span>
            <span className="card-number">05</span>
            <h3>굿즈 판매</h3>
            <p>소장 굿즈를 소개하고<br />팬들과 거래해요</p>
            <span className="card-arrow">↗</span>
          </Link>
        </div>
      </section>

      {/* COMMUNITY */}
      <section className="community-banner" id="community">
        <span>OUR LITTLE UNIVERSE</span>
        <h2>좋아하는 마음은 함께할수록 더 커지니까.</h2>
        <p>덕질 원정대에서 새로운 추억을 만들어 봐요.</p>
      </section>
    </>
  )
}

export default Home
