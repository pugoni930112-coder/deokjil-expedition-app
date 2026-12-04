
import { useEffect, useRef, useState } from 'react'
import { getSupabaseClient } from '../lib/supabase'
import './Records.css'

type RecordItem = {
  category: string
  title: string
  subtitle: string
  date: string
  place: string
  review: string
  icon: string
  image?: string
  mediaType?: 'image' | 'video'
  id?: string
}

type DatabaseRecord = {
  id: string
  category: string
  title: string
  subtitle: string
  event_date: string
  place: string
  review: string
  image_path: string | null
}

type RecordsProps = {
  userId?: string
  onRequireSignIn: () => void
}

const initialRecords: RecordItem[] = [
  {
    category: 'EXO 팬미팅',
    title: 'EXO 팬미팅',
    subtitle: 'TOGETHER AGAIN',
    date: '2026.10.25',
    place: '고척스카이돔',
    review: '오랜만에 EXO 완전체 무대! 도경수의 무대는 역시 최고였어요 ♡',
    icon: '✦',
  },
  {
    category: '무대인사',
    title: '영화 무대인사',
    subtitle: '실낙원',
    date: '2026.10.18',
    place: 'CGV 왕십리',
    review: '가까이에서 만난 도경수는 정말 멋졌어요!',
    icon: '✧',
  },
  {
    category: '팝업스토어',
    title: 'D.O. 팝업스토어',
    subtitle: 'SPECIAL POP-UP',
    date: '2026.09.28',
    place: '더현대 서울',
    review: '귀여운 굿즈들이 가득! 역시 놓칠 수 없죠 ♡',
    icon: '♡',
  },
  {
    category: 'EXO 콘서트',
    title: 'EXO 콘서트',
    subtitle: 'EXIST',
    date: '2026.07.12',
    place: 'KSPO DOME',
    review: 'EXO와 함께한 행복한 시간! 다시 또 꼭!',
    icon: '✦',
  },
  {
    category: '무대인사',
    title: '영화 무대인사',
    subtitle: '특별한 만남',
    date: '2026.06.14',
    place: 'CGV 왕십리',
    review: '따뜻한 미소와 반가운 인사, 잊지 못할 하루 ♡',
    icon: '✧',
  },
  {
    category: '기타 (생일파티, 팬싸인회 등)',
    title: 'EXO 콘서트 준비',
    subtitle: 'OUR PREPARATION',
    date: '2026.06.01',
    place: '집',
    review: '콘서트 준비부터 굿즈 정리까지! 설레는 마음으로 준비했어요.',
    icon: '♡',
  },
]

const categories = [
  '전체',
  '도경수 콘서트',
  '도경수 팬미팅',
  'EXO 콘서트',
  'EXO 팬미팅',
  '기타 (생일파티, 팬싸인회 등)',
  '무대인사',
  '팝업스토어',
]

function isVideoPath(path: string) {
  return /\.(mp4|webm|mov)$/i.test(path)
}

function readVideoDuration(file: File) {
  return new Promise<number>((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.onloadedmetadata = () => {
      const duration = video.duration
      URL.revokeObjectURL(url)
      if (Number.isFinite(duration)) resolve(duration)
      else reject(new Error('영상 길이를 확인할 수 없어요.'))
    }
    video.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('이 동영상 파일을 읽을 수 없어요.'))
    }
    video.src = url
  })
}

function Records({ userId, onRequireSignIn }: RecordsProps) {
  const [selectedCategory, setSelectedCategory] = useState('전체')
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [selectedMedia, setSelectedMedia] = useState<{ file: File; previewUrl: string; type: 'image' | 'video' } | null>(null)
  const [records, setRecords] = useState<RecordItem[]>(initialRecords)
  const [isLoadingRecords, setIsLoadingRecords] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('도경수 콘서트')
  const [date, setDate] = useState('')
  const [place, setPlace] = useState('')
  const [review, setReview] = useState('')
  const previewUrlRef = useRef<string | null>(null)

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
  }, [])

  const handleMediaSelection = async (file?: File) => {
    if (!file) return
    setSaveError('')
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    previewUrlRef.current = null
    setSelectedMedia(null)
    const isVideo = file.type.startsWith('video/')
    if (!isVideo && !file.type.startsWith('image/')) {
      setSaveError('사진 또는 동영상 파일을 선택해 주세요.')
      return
    }
    if (isVideo) {
      try {
        const duration = await readVideoDuration(file)
        if (duration > 60) {
          setSaveError('동영상은 1분 이내로 올려 주세요.')
          return
        }
      } catch (error) {
        setSaveError(error instanceof Error ? error.message : '동영상 길이를 확인하지 못했어요.')
        return
      }
    }
    const previewUrl = URL.createObjectURL(file)
    previewUrlRef.current = previewUrl
    setSelectedMedia({ file, previewUrl, type: isVideo ? 'video' : 'image' })
  }

  useEffect(() => {
    let isActive = true

    if (!userId) {
      setRecords(initialRecords)
      return () => { isActive = false }
    }

    const loadRecords = async () => {
      setIsLoadingRecords(true)
      const supabase = getSupabaseClient()
      const { data, error } = await supabase
        .from('expedition_records')
        .select('id, category, title, subtitle, event_date, place, review, image_path')
        .eq('user_id', userId)
        .order('event_date', { ascending: false })
        .order('created_at', { ascending: false })

      if (!isActive) return

      if (error) {
        setSaveError(`기록을 불러오지 못했어요: ${error.message}`)
        setRecords(initialRecords)
        setIsLoadingRecords(false)
        return
      }

      const savedRecords = await Promise.all((data as DatabaseRecord[]).map(async (record) => {
        let image: string | undefined
        if (record.image_path) {
          const { data: signedImage } = await supabase.storage
            .from('expedition-record-photos')
            .createSignedUrl(record.image_path, 60 * 60)
          image = signedImage?.signedUrl
        }

        return {
          id: record.id,
          category: record.category,
          title: record.title,
          subtitle: record.subtitle,
          date: record.event_date.replaceAll('-', '.'),
          place: record.place,
          review: record.review,
          icon: record.category === '무대인사' ? '✧' : record.category.startsWith('기타') ? '♡' : '✦',
          image,
          mediaType: record.image_path && isVideoPath(record.image_path) ? 'video' as const : 'image' as const,
        }
      }))

      if (isActive) {
        setRecords([...savedRecords, ...initialRecords])
        setIsLoadingRecords(false)
      }
    }

    void loadRecords()

    return () => { isActive = false }
  }, [userId])

  const filteredRecords =
    selectedCategory === '전체'
      ? records
      : records.filter((record) => record.category === selectedCategory)

  const handleSave = async () => {
    setSaveError('')

    if (!userId) {
      onRequireSignIn()
      return
    }

    if (!title.trim() || !date || !place.trim()) {
      alert('제목, 방문 날짜, 방문 장소를 입력해 주세요.')
      return
    }

    setIsSaving(true)
    const supabase = getSupabaseClient()
    let uploadedMediaPath: string | null = null

    try {
      if (selectedMedia) {
        const extension = selectedMedia.file.type === 'image/jpeg'
          ? 'jpg'
          : selectedMedia.file.type === 'video/quicktime'
            ? 'mov'
            : selectedMedia.file.type.split('/')[1]?.replace('svg+xml', 'svg') || selectedMedia.file.name.split('.').pop() || 'jpg'
        uploadedMediaPath = `${userId}/${crypto.randomUUID()}.${extension}`
        const { error: uploadError } = await supabase.storage
          .from('expedition-record-photos')
          .upload(uploadedMediaPath, selectedMedia.file, { contentType: selectedMedia.file.type, upsert: false })

        if (uploadError) throw uploadError
      }

      const { data, error } = await supabase
        .from('expedition_records')
        .insert({
          user_id: userId,
          category,
          title: title.trim(),
          subtitle: 'OUR FAN JOURNEY',
          event_date: date,
          place: place.trim(),
          review: review.trim(),
          image_path: uploadedMediaPath,
        })
        .select('id, category, title, subtitle, event_date, place, review, image_path')
        .single()

      if (error) throw error

      let savedImage: string | undefined = selectedMedia?.previewUrl
      if (data.image_path) {
        const { data: signedImage } = await supabase.storage
          .from('expedition-record-photos')
          .createSignedUrl(data.image_path, 60 * 60)
        savedImage = signedImage?.signedUrl || savedImage
      }

      const newRecord: RecordItem = {
        id: data.id,
        category: data.category,
        title: data.title,
        subtitle: data.subtitle,
        date: data.event_date.replaceAll('-', '.'),
        place: data.place,
        review: data.review,
        icon: data.category === '무대인사' ? '✧' : data.category.startsWith('기타') ? '♡' : '✦',
        image: savedImage,
        mediaType: selectedMedia?.type || (data.image_path && isVideoPath(data.image_path) ? 'video' : 'image'),
      }

      setRecords((previous) => [newRecord, ...previous])
      setTitle('')
      setCategory('도경수 콘서트')
      setDate('')
      setPlace('')
      setReview('')
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
      previewUrlRef.current = null
      setSelectedMedia(null)
      setIsFormOpen(false)
      alert('원정 기록이 Supabase에 저장되었어요!')
    } catch (error) {
      if (uploadedMediaPath) {
        await supabase.storage.from('expedition-record-photos').remove([uploadedMediaPath])
      }
      setSaveError(error instanceof Error ? error.message : '원정 기록을 저장하지 못했어요.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="records-page">

      <section className="records-hero">
        <div className="records-hero-content">
          <span className="section-label">OUR EXPEDITION RECORDS</span>
          <h1>우리의 원정 기록</h1>
          <p>
            도경수와 EXO 콘서트·팬미팅, 무대인사와 팝업스토어까지
            <br />
            도경수와 함께한 모든 순간을 기록하는 공간이에요.
          </p>
        </div>
        <div className="records-hero-decoration">
          <span>✦</span>
          <span>OUR DEAREST MOMENTS</span>
        </div>
      </section>

      <section className="records-content">
        <div className="records-toolbar">
          <div className="record-filters">
            {categories.map((category) => (
              <button
                key={category}
                className={
                  selectedCategory === category
                    ? 'record-filter active'
                    : 'record-filter'
                }
                onClick={() => setSelectedCategory(category)}
              >
                {category}
              </button>
            ))}
          </div>

          <button
  className="record-add-button"
  type="button"
  aria-expanded={isFormOpen}
  onClick={() => setIsFormOpen((open) => !open)}
>
  {isFormOpen ? '작성 닫기' : '+ 기록 추가하기'}
</button>
        </div>

        {isFormOpen && (
          <section className="record-inline-form" aria-labelledby="record-inline-title">
            <header className="record-inline-header">
              <div>
                <span className="section-label">NEW EXPEDITION</span>
                <h2 id="record-inline-title">새로운 원정 기록</h2>
                <p>소중했던 순간을 우리만의 기록으로 남겨보세요.</p>
              </div>
              <button type="button" className="record-inline-close" disabled={isSaving} onClick={() => setIsFormOpen(false)} aria-label="기록 작성 닫기">×</button>
            </header>

            <div className="record-inline-grid">
              <div className="record-inline-media record-modal-placeholder">
                <input
                  id="record-media"
                  type="file"
                  accept="image/*,video/mp4,video/webm,video/quicktime"
                  style={{ display: 'none' }}
                  onChange={(event) => { void handleMediaSelection(event.target.files?.[0]); event.target.value = '' }}
                />
                <label htmlFor="record-media" className="record-photo-label">
                  {selectedMedia ? (
                    selectedMedia.type === 'video' ? (
                      <video src={selectedMedia.previewUrl} controls playsInline className="record-photo-preview" aria-label="선택한 원정 기록 동영상 미리보기" />
                    ) : (
                      <img src={selectedMedia.previewUrl} alt="선택한 원정 기록 사진" className="record-photo-preview" />
                    )
                  ) : (
                    <><span>＋</span><p>사진 또는 동영상 첨부하기</p><small>클릭해서 파일을 선택해 주세요.</small></>
                  )}
                </label>
                <p className="record-media-hint">사진 또는 동영상을 첨부할 수 있어요. 동영상 길이는 최대 1분으로 제한됩니다.</p>
                {selectedMedia && (
                  <button type="button" className="record-photo-change" onClick={() => {
                    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
                    previewUrlRef.current = null
                    setSelectedMedia(null)
                    const input = document.getElementById('record-media') as HTMLInputElement
                    input.value = ''
                  }}>첨부 다시 선택하기</button>
                )}
              </div>

              <div className="record-inline-fields">
                <label className="record-modal-label">
                  기록 제목
                  <input placeholder="예: EXO 콘서트 다녀온 날" value={title} onChange={(event) => setTitle(event.target.value)} />
                </label>
                <label className="record-modal-label">
                  카테고리
                  <select value={category} onChange={(event) => setCategory(event.target.value)}>
                    {categories.slice(1).map((item) => <option key={item}>{item}</option>)}
                  </select>
                </label>
                <div className="record-modal-row">
                  <label className="record-modal-label">
                    방문 날짜
                    <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
                  </label>
                  <label className="record-modal-label">
                    방문 장소
                    <input placeholder="방문 장소" value={place} onChange={(event) => setPlace(event.target.value)} />
                  </label>
                </div>
                <label className="record-modal-label">
                  나의 후기
                  <textarea placeholder="오늘의 특별했던 순간을 기록해 보세요." value={review} onChange={(event) => setReview(event.target.value)} />
                </label>
              </div>
            </div>

            {saveError && <p className="record-save-error">{saveError}</p>}
            <div className="record-modal-actions">
              <button type="button" className="record-cancel-button" disabled={isSaving} onClick={() => setIsFormOpen(false)}>취소</button>
              <button type="button" className="record-save-button" disabled={isSaving} onClick={handleSave}>{isSaving ? '저장 중…' : '기록 저장하기'}</button>
            </div>
          </section>
        )}

        {saveError && !isFormOpen && <p className="record-save-error">{saveError}</p>}
        {isLoadingRecords && <p className="records-status">저장된 원정 기록을 불러오는 중…</p>}

        <div className="records-list-heading">
          <span>총 {filteredRecords.length}개의 기록</span>
          <span className="records-sort">최신순　⌄</span>
        </div>

        <div className="records-grid">
          {filteredRecords.map((record, index) => (
            <article className="record-card" key={index}>
              <div className={`record-image-placeholder image-${index % 3}`}>
  {record.image ? (
    record.mediaType === 'video' ? (
      <video src={record.image} controls playsInline preload="metadata" className="record-card-image" aria-label={`${record.title} 동영상`} />
    ) : (
      <img src={record.image} alt={record.title} className="record-card-image" />
    )
  ) : (
    <>
      <span>{record.icon}</span>
      <small>{record.category}</small>
    </>
  )}
</div>

              <div className="record-card-content">
                <span className="record-category">
                  {record.category}
                </span>
                <h3>{record.title}</h3>
                <span className="record-subtitle">{record.subtitle}</span>

                <div className="record-meta">
                  <span>▣ {record.date}</span>
                  <span>⌖ {record.place}</span>
                </div>

                <p>{record.review}</p>

                <div className="record-card-bottom">
                  <span>♡ 좋아요</span>
                  <span>댓글 남기기　›</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  )
}

export default Records
