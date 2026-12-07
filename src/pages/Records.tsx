
import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase'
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
  author_nickname?: string
  imagePath?: string | null
  isOwner?: boolean
  likeCount?: number
  commentCount?: number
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
  author_nickname: string
  is_owner?: boolean
}

type RecordsProps = {
  userId?: string
  userNickname?: string
  onRequireSignIn: () => void
}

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

function Records({ userId, userNickname, onRequireSignIn }: RecordsProps) {
  const [selectedCategory, setSelectedCategory] = useState('전체')
  const [currentPage, setCurrentPage] = useState(1)
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [selectedRecord, setSelectedRecord] = useState<RecordItem | null>(null)
  const [recordComments, setRecordComments] = useState<Array<{ id: string; author_nickname: string; content: string; created_at: string; is_owner: boolean }>>([])
  const [likedRecordIds, setLikedRecordIds] = useState<string[]>([])
  const [commentDraft, setCommentDraft] = useState('')
  const [detailError, setDetailError] = useState('')
  const [isLoadingComments, setIsLoadingComments] = useState(false)
  const [isSavingComment, setIsSavingComment] = useState(false)
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editingCommentDraft, setEditingCommentDraft] = useState('')
  const [busyCommentId, setBusyCommentId] = useState<string | null>(null)
  const [selectedMedia, setSelectedMedia] = useState<{ file: File; previewUrl: string; type: 'image' | 'video' } | null>(null)
  const [records, setRecords] = useState<RecordItem[]>([])
  const [isLoadingRecords, setIsLoadingRecords] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isDeletingRecord, setIsDeletingRecord] = useState(false)
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null)
  const [existingImagePath, setExistingImagePath] = useState<string | null>(null)
  const [existingImageUrl, setExistingImageUrl] = useState<string | null>(null)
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

    if (!isSupabaseConfigured()) {
      setRecords([])
      setIsLoadingRecords(false)
      return () => { isActive = false }
    }

    const loadRecords = async () => {
      setIsLoadingRecords(true)
      const supabase = getSupabaseClient()
      const { data, error } = await supabase
        .from('expedition_records_public')
        .select('id, category, title, subtitle, event_date, place, review, image_path, author_nickname, is_owner')
        .order('event_date', { ascending: false })
        .order('created_at', { ascending: false })

      if (!isActive) return

      if (error) {
        setSaveError(`기록을 불러오지 못했어요: ${error.message}`)
        setRecords([])
        setIsLoadingRecords(false)
        return
      }

      const recordIds = (data || []).map((record) => record.id)
      const [engagementResponse, likedResponse] = await Promise.all([
        supabase.from('expedition_record_engagement_counts').select('record_id, like_count, comment_count').in('record_id', recordIds),
        userId
          ? supabase.from('expedition_record_likes').select('record_id').eq('user_id', userId).in('record_id', recordIds)
          : Promise.resolve({ data: [], error: null }),
      ])
      const engagementByRecord = new Map((engagementResponse.data || []).map((item) => [item.record_id, item]))
      setLikedRecordIds(userId ? (likedResponse.data || []).map((like) => like.record_id) : [])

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
          imagePath: record.image_path,
          isOwner: record.is_owner,
          mediaType: record.image_path && isVideoPath(record.image_path) ? 'video' as const : 'image' as const,
          author_nickname: record.author_nickname,
          likeCount: engagementByRecord.get(record.id)?.like_count || 0,
          commentCount: engagementByRecord.get(record.id)?.comment_count || 0,
        }
      }))

      if (isActive) {
        setRecords(savedRecords)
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
  const pageSize = 6
  const pageCount = Math.ceil(filteredRecords.length / pageSize)
  const visiblePage = Math.min(currentPage, Math.max(pageCount, 1))
  const pageRecords = filteredRecords.slice((visiblePage - 1) * pageSize, visiblePage * pageSize)

  const updateRecordEngagement = (recordId: string, likeCount: number, commentCount?: number) => {
    setRecords((current) => current.map((record) => record.id === recordId
      ? { ...record, likeCount, ...(commentCount === undefined ? {} : { commentCount }) }
      : record))
    setSelectedRecord((current) => current?.id === recordId
      ? { ...current, likeCount, ...(commentCount === undefined ? {} : { commentCount }) }
      : current)
  }

  const refreshRecordEngagement = async (recordId: string) => {
    const { data } = await getSupabaseClient()
      .from('expedition_record_engagement_counts')
      .select('like_count, comment_count')
      .eq('record_id', recordId)
      .single()
    if (data) updateRecordEngagement(recordId, data.like_count, data.comment_count)
  }

  const handleOpenRecord = async (record: RecordItem) => {
    setSelectedRecord(record)
    setRecordComments([])
    setCommentDraft('')
    setDetailError('')
    if (!record.id) return
    setIsLoadingComments(true)
    const { data, error } = await getSupabaseClient()
      .from('expedition_record_comments_public')
      .select('id, author_nickname, content, created_at, is_owner')
      .eq('record_id', record.id)
      .order('created_at', { ascending: true })
    if (error) setDetailError(`댓글을 불러오지 못했어요: ${error.message}`)
    else setRecordComments(data || [])
    setIsLoadingComments(false)
  }

  const handleSaveRecordComment = async (commentId: string) => {
    const content = editingCommentDraft.trim()
    if (!userId || !content || content.length > 1000) return
    setBusyCommentId(commentId)
    const { data, error } = await getSupabaseClient().from('expedition_record_comments')
      .update({ content }).eq('id', commentId).select('id').maybeSingle()
    if (error || !data) setDetailError('댓글을 수정하지 못했어요. 잠시 후 다시 시도해 주세요.')
    else {
      setRecordComments((current) => current.map((comment) => comment.id === commentId ? { ...comment, content } : comment))
      setEditingCommentId(null)
      setEditingCommentDraft('')
    }
    setBusyCommentId(null)
  }

  const handleDeleteRecordComment = async (commentId: string) => {
    if (!userId || !window.confirm('이 댓글을 삭제할까요?')) return
    setBusyCommentId(commentId)
    const { data, error } = await getSupabaseClient().from('expedition_record_comments')
      .delete().eq('id', commentId).select('id').maybeSingle()
    if (error || !data) setDetailError('댓글을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.')
    else {
      setRecordComments((current) => current.filter((comment) => comment.id !== commentId))
      if (selectedRecord?.id) {
        setSelectedRecord((current) => current ? { ...current, commentCount: Math.max(0, (current.commentCount || 0) - 1) } : current)
        await refreshRecordEngagement(selectedRecord.id)
      }
    }
    setBusyCommentId(null)
  }

  const handleToggleLike = async (event: MouseEvent<HTMLButtonElement>, record: RecordItem) => {
    event.stopPropagation()
    if (!record.id) return
    const recordId = record.id
    if (!userId) {
      onRequireSignIn()
      return
    }
    const wasLiked = likedRecordIds.includes(record.id)
    const result = wasLiked
      ? await getSupabaseClient().from('expedition_record_likes').delete().eq('record_id', recordId).eq('user_id', userId)
      : await getSupabaseClient().from('expedition_record_likes').insert({ record_id: recordId, user_id: userId })
    if (result.error) {
      setDetailError('좋아요를 반영하지 못했어요. 잠시 후 다시 시도해 주세요.')
      return
    }
    setLikedRecordIds((current) => wasLiked ? current.filter((id) => id !== recordId) : [...current, recordId])
    await refreshRecordEngagement(recordId)
  }

  const handleSubmitComment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const content = commentDraft.trim()
    if (!selectedRecord?.id || !content) return
    if (!userId) {
      onRequireSignIn()
      return
    }
    setIsSavingComment(true)
    setDetailError('')
    const { error } = await getSupabaseClient()
      .from('expedition_record_comments')
      .insert({ record_id: selectedRecord.id, user_id: userId, content })
    if (error) setDetailError('댓글을 등록하지 못했어요. 잠시 후 다시 시도해 주세요.')
    else {
      setCommentDraft('')
      await handleOpenRecord({ ...selectedRecord, commentCount: (selectedRecord.commentCount || 0) + 1 })
      await refreshRecordEngagement(selectedRecord.id)
    }
    setIsSavingComment(false)
  }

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

      const recordValues = {
        category,
        title: title.trim(),
        subtitle: 'OUR FAN JOURNEY',
        event_date: date,
        place: place.trim(),
        review: review.trim(),
        image_path: uploadedMediaPath || existingImagePath,
      }
      const columns = 'id, category, title, subtitle, event_date, place, review, image_path, author_nickname'
      let data: DatabaseRecord | null = null
      if (editingRecordId) {
        const response = await supabase.from('expedition_records').update(recordValues).eq('id', editingRecordId).select(columns).maybeSingle()
        if (response.error) throw response.error
        if (!response.data) throw new Error('수정 권한이 없거나 기록을 찾을 수 없어요.')
        data = response.data as DatabaseRecord
        if (existingImagePath && existingImagePath !== data.image_path) {
          await supabase.storage.from('expedition-record-photos').remove([existingImagePath])
        }
      } else {
        const response = await supabase.from('expedition_records').insert({ user_id: userId, ...recordValues }).select(columns).single()
        if (response.error) throw response.error
        data = response.data as DatabaseRecord
      }

      let savedImage: string | undefined = selectedMedia?.previewUrl || existingImageUrl || undefined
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
        imagePath: data.image_path,
        isOwner: true,
        mediaType: selectedMedia?.type || (data.image_path && isVideoPath(data.image_path) ? 'video' : 'image'),
        author_nickname: data.author_nickname || userNickname || '팬',
        likeCount: 0,
        commentCount: 0,
      }

      setRecords((previous) => editingRecordId
        ? previous.map((record) => record.id === editingRecordId
          ? { ...record, ...newRecord, likeCount: record.likeCount, commentCount: record.commentCount }
          : record)
        : [newRecord, ...previous])
      if (!editingRecordId) setCurrentPage(1)
      setTitle('')
      setCategory('도경수 콘서트')
      setDate('')
      setPlace('')
      setReview('')
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
      previewUrlRef.current = null
      setSelectedMedia(null)
      setEditingRecordId(null)
      setExistingImagePath(null)
      setExistingImageUrl(null)
      setIsFormOpen(false)
      setSelectedRecord(null)
    } catch (error) {
      if (uploadedMediaPath) {
        await supabase.storage.from('expedition-record-photos').remove([uploadedMediaPath])
      }
      setSaveError(error instanceof Error ? error.message : '원정 기록을 저장하지 못했어요.')
    } finally {
      setIsSaving(false)
    }
  }

  const handleEditRecord = (record: RecordItem) => {
    if (!record.id || !record.isOwner) return
    setEditingRecordId(record.id)
    setTitle(record.title)
    setCategory(record.category)
    setDate(record.date.replaceAll('.', '-'))
    setPlace(record.place)
    setReview(record.review)
    setExistingImagePath(record.imagePath || null)
    setExistingImageUrl(record.image || null)
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    previewUrlRef.current = null
    setSelectedMedia(null)
    setSelectedRecord(null)
    setSaveError('')
    setIsFormOpen(true)
  }

  const handleDeleteRecord = async (record: RecordItem) => {
    if (!record.id || !record.isOwner || !userId || !window.confirm('이 원정 기록을 삭제할까요? 좋아요와 댓글도 함께 삭제돼요.')) return
    setIsDeletingRecord(true)
    setDetailError('')
    const client = getSupabaseClient()
    const { data, error } = await client.from('expedition_records').delete().eq('id', record.id).select('id').maybeSingle()
    if (error || !data) {
      setDetailError('원정 기록을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.')
      setIsDeletingRecord(false)
      return
    }
    if (record.imagePath) await client.storage.from('expedition-record-photos').remove([record.imagePath])
    setRecords((current) => current.filter((item) => item.id !== record.id))
    setSelectedRecord(null)
    setIsDeletingRecord(false)
  }

  const handleRecordFormToggle = () => {
    if (isFormOpen) {
      setIsFormOpen(false)
      setEditingRecordId(null)
      setExistingImagePath(null)
      setExistingImageUrl(null)
      return
    }
    if (!userId) {
      onRequireSignIn()
      return
    }
    setEditingRecordId(null)
    setExistingImagePath(null)
    setExistingImageUrl(null)
    setTitle('')
    setCategory('도경수 콘서트')
    setDate('')
    setPlace('')
    setReview('')
    setIsFormOpen(true)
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
                onClick={() => { setSelectedCategory(category); setCurrentPage(1) }}
              >
                {category}
              </button>
            ))}
          </div>

          <button
  className="record-add-button"
  type="button"
  aria-expanded={isFormOpen}
  onClick={handleRecordFormToggle}
>
  {isFormOpen ? '작성 닫기' : '+ 기록 추가하기'}
</button>
        </div>

        {isFormOpen && (
          <section className="record-inline-form" aria-labelledby="record-inline-title">
            <header className="record-inline-header">
              <div>
                <span className="section-label">NEW EXPEDITION</span>
                <h2 id="record-inline-title">{editingRecordId ? '원정 기록 수정' : '새로운 원정 기록'}</h2>
                <p>작성자 닉네임과 기록, 사진·영상은 다른 팬에게 공개되며 좋아요와 댓글을 받을 수 있어요. 연락처나 주소 등 개인정보는 적지 마세요.</p>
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
                  ) : existingImageUrl ? (
                    existingImageUrl && existingImagePath && isVideoPath(existingImagePath)
                      ? <video src={existingImageUrl} controls playsInline className="record-photo-preview" aria-label="기존 원정 기록 동영상" />
                      : <img src={existingImageUrl} alt="기존 원정 기록 사진" className="record-photo-preview" />
                  ) : (
                    <><span>＋</span><p>사진 또는 동영상 첨부하기</p><small>클릭해서 파일을 선택해 주세요.</small></>
                  )}
                </label>
                <p className="record-media-hint">사진 또는 동영상을 첨부할 수 있어요. 동영상 길이는 최대 1분으로 제한됩니다.</p>
                {existingImagePath && <button type="button" className="record-photo-change" disabled={isSaving} onClick={() => { setExistingImagePath(null); setExistingImageUrl(null) }}>기존 첨부 삭제</button>}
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
              <button type="button" className="record-cancel-button" disabled={isSaving} onClick={() => { setIsFormOpen(false); setEditingRecordId(null); setExistingImagePath(null); setExistingImageUrl(null) }}>취소</button>
              <button type="button" className="record-save-button" disabled={isSaving} onClick={handleSave}>{isSaving ? '저장 중…' : editingRecordId ? '수정 완료' : '기록 저장하기'}</button>
            </div>
          </section>
        )}

        {saveError && !isFormOpen && <p className="record-save-error">{saveError}</p>}
        {isLoadingRecords && <p className="records-status">저장된 원정 기록을 불러오는 중…</p>}

        <div className="records-list-heading">
          <span>총 {filteredRecords.length}개의 기록{filteredRecords.length > 0 && ` · ${((visiblePage - 1) * pageSize) + 1}–${Math.min(visiblePage * pageSize, filteredRecords.length)}번째`}</span>
          <span className="records-sort">최신순　⌄</span>
        </div>

        {filteredRecords.length === 0 && !isLoadingRecords ? (
          <div className="records-empty-state">
            <span aria-hidden="true">✦</span>
            <h2>{selectedCategory === '전체' ? '아직 원정 기록이 없어요' : '이 분류의 기록이 없어요'}</h2>
            <p>첫 기록을 남기고 팬들과 추억을 나눠보세요.</p>
            <button type="button" className="record-add-button" onClick={handleRecordFormToggle}>+ 첫 기록 남기기</button>
          </div>
        ) : (
        <div className="records-grid">
          {pageRecords.map((record, index) => (
            <article
              className="record-card"
              key={record.id || `${record.title}-${index}`}
              tabIndex={0}
              aria-label={`${record.title} 기록 상세 보기`}
              onClick={() => void handleOpenRecord(record)}
              onKeyDown={(event) => { if (event.currentTarget === event.target && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); void handleOpenRecord(record) } }}
            >
              <div className={`record-image-placeholder image-${index % 3}`}>
  {record.image ? (
    record.mediaType === 'video' ? (
      <video src={record.image} controls playsInline preload="metadata" className="record-card-image" aria-label={`${record.title} 동영상`} onClick={(event) => event.stopPropagation()} />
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
                  <button type="button" className={`record-like-button${record.id && likedRecordIds.includes(record.id) ? ' is-liked' : ''}`} aria-pressed={record.id ? likedRecordIds.includes(record.id) : false} onClick={(event) => { void handleToggleLike(event, record) }}>♡ 좋아요 {record.likeCount || 0}</button>
                  <button type="button" className="record-comment-button" onClick={(event) => { event.stopPropagation(); void handleOpenRecord(record) }}>댓글 {record.commentCount || 0}　›</button>
                </div>
              </div>
            </article>
          ))}
        </div>
        )}

        {pageCount > 1 && (
          <nav className="records-pagination" aria-label="원정 기록 페이지">
            <button type="button" disabled={visiblePage === 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} aria-label="이전 페이지">‹</button>
            {Array.from({ length: pageCount }, (_, index) => index + 1).map((page) => (
              <button key={page} type="button" className={visiblePage === page ? 'is-current' : ''} aria-current={visiblePage === page ? 'page' : undefined} onClick={() => setCurrentPage(page)}>{page}</button>
            ))}
            <button type="button" disabled={visiblePage === pageCount} onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))} aria-label="다음 페이지">›</button>
          </nav>
        )}
      </section>

      {selectedRecord && (
        <div className="record-modal-overlay record-detail-overlay" onClick={() => setSelectedRecord(null)}>
          <article className="record-modal record-detail-modal" role="dialog" aria-modal="true" aria-labelledby="record-detail-title" onClick={(event) => event.stopPropagation()}>
            <header className="record-modal-header">
              <div><span className="section-label">{selectedRecord.category}</span><h2 id="record-detail-title">{selectedRecord.title}</h2></div>
              <button type="button" className="record-modal-close" aria-label="기록 닫기" onClick={() => setSelectedRecord(null)}>×</button>
            </header>
            <p className="record-detail-author">{selectedRecord.author_nickname || '팬'} · {selectedRecord.date} · {selectedRecord.place}</p>
            {selectedRecord.isOwner && <div className="record-owner-actions"><button type="button" onClick={() => handleEditRecord(selectedRecord)}>내 기록 수정</button><button className="record-owner-delete" type="button" disabled={isDeletingRecord} onClick={() => void handleDeleteRecord(selectedRecord)}>{isDeletingRecord ? '삭제 중…' : '내 기록 삭제'}</button></div>}
            {selectedRecord.image && (selectedRecord.mediaType === 'video'
              ? <video className="record-detail-media" src={selectedRecord.image} controls playsInline preload="metadata" />
              : <img className="record-detail-media" src={selectedRecord.image} alt={selectedRecord.title} />)}
            <p className="record-detail-review">{selectedRecord.review || '남겨둔 후기가 없어요.'}</p>
            <button type="button" className={`record-detail-like${selectedRecord.id && likedRecordIds.includes(selectedRecord.id) ? ' is-liked' : ''}`} aria-pressed={selectedRecord.id ? likedRecordIds.includes(selectedRecord.id) : false} onClick={(event) => { void handleToggleLike(event, selectedRecord) }}>
              {selectedRecord.id && likedRecordIds.includes(selectedRecord.id) ? '♥ 좋아요' : '♡ 좋아요'} · {selectedRecord.likeCount || 0}
            </button>
            <section className="record-comments" aria-labelledby="record-comments-title">
              <h3 id="record-comments-title">댓글 {selectedRecord.commentCount || 0}</h3>
              {isLoadingComments ? <p className="record-comments-empty">댓글을 불러오는 중이에요…</p> : recordComments.length === 0 ? (
                <p className="record-comments-empty">첫 댓글을 남겨보세요.</p>
              ) : recordComments.map((comment) => (
                <article className="record-comment" key={comment.id}>
                  <strong>{comment.author_nickname}</strong>
                  <time dateTime={comment.created_at}>{new Date(comment.created_at).toLocaleString('ko-KR')}</time>
                  {comment.is_owner && editingCommentId !== comment.id && <div className="record-comment-actions"><button type="button" onClick={() => { setEditingCommentId(comment.id); setEditingCommentDraft(comment.content); setDetailError('') }}>수정</button><button type="button" className="record-comment-delete" disabled={busyCommentId === comment.id} onClick={() => void handleDeleteRecordComment(comment.id)}>{busyCommentId === comment.id ? '처리 중…' : '삭제'}</button></div>}
                  {editingCommentId === comment.id ? <div className="record-comment-edit"><textarea value={editingCommentDraft} onChange={(event) => setEditingCommentDraft(event.target.value)} maxLength={1000} rows={3} aria-label="댓글 수정" /><div><button type="button" disabled={busyCommentId === comment.id} onClick={() => { setEditingCommentId(null); setEditingCommentDraft('') }}>취소</button><button type="button" disabled={!editingCommentDraft.trim() || busyCommentId === comment.id} onClick={() => void handleSaveRecordComment(comment.id)}>{busyCommentId === comment.id ? '저장 중…' : '저장'}</button></div></div> : <p>{comment.content}</p>}
                </article>
              ))}
              <form className="record-comment-form" onSubmit={handleSubmitComment}>
                <textarea value={commentDraft} onChange={(event) => setCommentDraft(event.target.value)} maxLength={1000} rows={3} placeholder={userId ? '따뜻한 댓글을 남겨주세요.' : '댓글을 남기려면 로그인해 주세요.'} aria-label="댓글 내용" />
                <button type="submit" disabled={!commentDraft.trim() || isSavingComment}>{isSavingComment ? '등록 중…' : '댓글 등록'}</button>
              </form>
              {detailError && <p className="record-detail-error" role="alert">{detailError}</p>}
            </section>
          </article>
        </div>
      )}
    </div>
  )
}

export default Records
