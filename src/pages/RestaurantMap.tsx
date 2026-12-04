import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase'
import './RestaurantMap.css'

type RestaurantCategory = '맛집' | '카페' | '팝업스토어' | '기타'

type FanRestaurant = {
  id: string
  name: string
  address: string
  category: RestaurantCategory
  description: string
  evidence: string
  foods: string
  latitude: number
  longitude: number
  created_at: string
  is_owner?: boolean
}

type EvidenceMedia = { url: string; name: string; type: string }
type RestaurantContribution = {
  id: string
  restaurant_id: string
  author_label: string
  evidence: string
  foods: string
  media: EvidenceMedia[]
  created_at: string
  is_owner?: boolean
}

type RestaurantMapProps = {
  userId?: string
  onRequireSignIn: () => void
}

type PickedLocation = { latitude: number; longitude: number }
type VworldPlace = {
  id: string
  title: string
  category: string
  address: string
  latitude: number
  longitude: number
}

declare global {
  interface Window {
    vw?: any
    ol?: any
  }
}

const apiKey = import.meta.env.VITE_VWORLD_API_KEY?.trim() || ''

const emptyForm = {
  name: '',
  address: '',
  category: '맛집' as RestaurantCategory,
  description: '',
  evidence: '',
  foods: '',
}

const evidenceBucket = 'fan-restaurant-evidence'
const maxEvidenceFiles = 4
const maxEvidenceFileSize = 25 * 1024 * 1024

function normalizePlaceName(value: string) {
  return value.toLocaleLowerCase('ko-KR').replace(/[^\p{L}\p{N}]/gu, '')
}

function evidenceStoragePath(url: string) {
  const marker = '/object/public/fan-restaurant-evidence/'
  const markerIndex = url.indexOf(marker)
  if (markerIndex < 0) return null
  try { return decodeURIComponent(url.slice(markerIndex + marker.length)) } catch { return null }
}

function ContributionHistory({ items, emptyText, onEdit, onDelete }: { items: RestaurantContribution[]; emptyText: string; onEdit?: (item: RestaurantContribution) => void; onDelete?: (item: RestaurantContribution) => void }) {
  const safeItems = Array.isArray(items) ? items : []
  if (safeItems.length === 0) return <p className="restaurant-history-empty">{emptyText}</p>

  return (
    <div className="restaurant-history-list">
      {safeItems.map((item) => {
        const media = Array.isArray(item.media)
          ? item.media.filter((file) => file && typeof file.url === 'string' && typeof file.type === 'string')
          : []
        return (
        <article className="restaurant-history-item" key={item.id}>
          <div className="restaurant-history-meta"><strong>{item.author_label || '팬'}</strong><time>{new Date(item.created_at).toLocaleDateString('ko-KR')}</time></div>
          {item.is_owner && (onEdit || onDelete) && <div className="restaurant-owner-actions">{onEdit && <button type="button" onClick={() => onEdit(item)}>내 정보 수정</button>}{onDelete && <button className="restaurant-owner-delete" type="button" onClick={() => onDelete(item)}>내 정보 삭제</button>}</div>}
          {item.evidence && <p>{item.evidence}</p>}
          {item.foods && <p><b>경수가 먹은 음식</b> · {item.foods}</p>}
          {media.length > 0 && (
            <div className="restaurant-evidence-gallery">
              {media.map((file) => file.type.startsWith('video/') ? (
                <video controls preload="metadata" key={file.url} src={file.url} aria-label={file.name} />
              ) : (
                <a href={file.url} target="_blank" rel="noreferrer" key={file.url}>
                  <img src={file.url} alt={file.name || '맛집 근거 이미지'} loading="lazy" />
                </a>
              ))}
            </div>
          )}
        </article>
        )
      })}
    </div>
  )
}

function waitForVworldApi(): Promise<void> {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now()
    const checkApi = () => {
      if (window.vw?.ol3?.Map && window.ol) {
        resolve()
        return
      }
      if (Date.now() - startedAt > 12000) {
        reject(new Error('브이월드 지도 API를 불러오지 못했어요. 인증키와 등록 도메인을 확인해 주세요.'))
        return
      }
      window.setTimeout(checkApi, 100)
    }
    checkApi()
  })
}

function searchVworldPlaces(query: string): Promise<VworldPlace[]> {
  return new Promise((resolve, reject) => {
    const callbackName = `vworldSearch_${Date.now()}_${Math.random().toString(36).slice(2)}`
    const callbackHost = window as unknown as Record<string, unknown>
    const script = document.createElement('script')
    const params = new URLSearchParams({
      request: 'search',
      type: 'PLACE',
      apiKey,
      query,
      page: '1',
      size: '10',
      crs: 'EPSG:4326',
      callback: callbackName,
    })
    let timeoutId = 0

    const cleanup = () => {
      window.clearTimeout(timeoutId)
      script.remove()
      delete callbackHost[callbackName]
    }

    callbackHost[callbackName] = (payload: any) => {
      cleanup()
      const response = payload?.response
      if (response?.status !== 'OK') {
        if (response?.status === 'NOT_FOUND') {
          resolve([])
          return
        }
        reject(new Error(response?.error?.text || '브이월드 장소 검색에 실패했어요.'))
        return
      }

      const items = Array.isArray(response.result?.items) ? response.result.items : []
      const places = items.flatMap((item: any, index: number) => {
        const longitude = Number(item.point?.x)
        const latitude = Number(item.point?.y)
        if (
          !Number.isFinite(longitude) ||
          !Number.isFinite(latitude) ||
          longitude < -180 || longitude > 180 ||
          latitude < -90 || latitude > 90
        ) return []
        return [{
          id: String(item.id || `${item.title}-${longitude}-${latitude}-${index}`),
          title: String(item.title || '검색한 장소'),
          category: String(item.category || '장소'),
          address: String(item.address?.road || item.address?.parcel || ''),
          latitude,
          longitude,
        }]
      })
      resolve(places)
    }

    script.onerror = () => {
      cleanup()
      reject(new Error('브이월드 검색 서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.'))
    }
    script.src = `https://api.vworld.kr/req/search?${params.toString()}`
    timeoutId = window.setTimeout(() => {
      cleanup()
      reject(new Error('장소 검색 응답이 늦어지고 있어요. 잠시 후 다시 시도해 주세요.'))
    }, 15000)
    document.body.appendChild(script)
  })
}

function RestaurantMap({ userId, onRequireSignIn }: RestaurantMapProps) {
  const mapElement = useRef<HTMLDivElement>(null)
  const mapRef = useRef<any>(null)
  const vectorSourceRef = useRef<any>(null)
  const searchVectorSourceRef = useRef<any>(null)
  const isPickingRef = useRef(false)
  const [restaurants, setRestaurants] = useState<FanRestaurant[]>([])
  const [contributions, setContributions] = useState<RestaurantContribution[]>([])
  const [selectedRestaurant, setSelectedRestaurant] = useState<FanRestaurant | null>(null)
  const [existingRestaurant, setExistingRestaurant] = useState<FanRestaurant | null>(null)
  const [pickedLocation, setPickedLocation] = useState<PickedLocation | null>(null)
  const [isPickingLocation, setIsPickingLocation] = useState(false)
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingRestaurantId, setEditingRestaurantId] = useState<string | null>(null)
  const [editingContributionId, setEditingContributionId] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isMapReady, setIsMapReady] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [mapError, setMapError] = useState('')
  const [error, setError] = useState('')
  const [searchText, setSearchText] = useState('')
  const [placeQuery, setPlaceQuery] = useState('')
  const [searchResults, setSearchResults] = useState<VworldPlace[]>([])
  const [selectedSearchPlace, setSelectedSearchPlace] = useState<VworldPlace | null>(null)
  const [isSearchingPlaces, setIsSearchingPlaces] = useState(false)
  const [placeSearchError, setPlaceSearchError] = useState('')
  const [form, setForm] = useState(emptyForm)
  const [evidenceFiles, setEvidenceFiles] = useState<File[]>([])
  const [retainedEvidenceMedia, setRetainedEvidenceMedia] = useState<EvidenceMedia[]>([])
  const [originalEvidenceMedia, setOriginalEvidenceMedia] = useState<EvidenceMedia[]>([])
  const [allowNewPlace, setAllowNewPlace] = useState(false)

  const loadRestaurants = useCallback(async () => {
    if (!isSupabaseConfigured()) {
      setIsLoading(false)
      setError('맛집 목록 연결을 준비 중이에요.')
      return
    }

    const { data, error: loadError } = await getSupabaseClient()
      .from('fan_restaurants_public')
      .select('id, name, address, category, description, evidence, foods, latitude, longitude, created_at, is_owner')
      .order('created_at', { ascending: false })

    if (loadError) {
      setError(`맛집 목록을 불러오지 못했어요: ${loadError.message}`)
      setRestaurants([])
    } else {
      setError('')
      setRestaurants((data || []) as FanRestaurant[])
    }
    setIsLoading(false)
  }, [])

  useEffect(() => {
    void loadRestaurants()
  }, [loadRestaurants])

  const loadContributions = useCallback(async () => {
    const { data, error: loadError } = await getSupabaseClient()
      .from('fan_restaurant_contributions_public')
      .select('id, restaurant_id, author_label, evidence, foods, media, created_at, is_owner')
      .order('created_at', { ascending: false })

    if (loadError) {
      setError(`맛집 추가 정보를 불러오지 못했어요: ${loadError.message}`)
      setContributions([])
      return
    }
    setContributions((data || []) as RestaurantContribution[])
  }, [])

  useEffect(() => {
    if (isSupabaseConfigured()) void loadContributions()
  }, [loadContributions])

  useEffect(() => {
    isPickingRef.current = isPickingLocation
  }, [isPickingLocation])

  useEffect(() => {
    if (!apiKey) {
      setMapError('브이월드 인증키를 연결하면 지도를 표시할 수 있어요.')
      return
    }

    let isCancelled = false
    let map: any
    let resizeObserver: ResizeObserver | undefined

    void waitForVworldApi()
      .then(() => {
        if (isCancelled || !mapElement.current) return

        const vw = window.vw
        const ol = window.ol
        vw.ol3.MapOptions = {
          basemapType: vw.ol3.BasemapType.GRAPHIC,
          controlDensity: vw.ol3.DensityType.BASIC,
          interactionDensity: vw.ol3.DensityType.FULL,
          controlsAutoArrange: true,
          homePosition: vw.ol3.CameraPosition,
          initPosition: vw.ol3.CameraPosition,
        }

        const mapId = `restaurant-map-${Math.random().toString(36).slice(2)}`
        mapElement.current.id = mapId
        map = new vw.ol3.Map(mapId, vw.ol3.MapOptions)
        mapRef.current = map

        const center = ol.proj.transform([127.0, 37.5665], 'EPSG:4326', 'EPSG:3857')
        map.getView().setCenter(center)
        map.getView().setZoom(11)

        const source = new ol.source.Vector()
        const markerLayer = new ol.layer.Vector({ source })
        map.addLayer(markerLayer)
        vectorSourceRef.current = source

        const searchSource = new ol.source.Vector()
        const searchMarkerLayer = new ol.layer.Vector({ source: searchSource })
        map.addLayer(searchMarkerLayer)
        searchVectorSourceRef.current = searchSource

        map.on('click', (event: any) => {
          try {
            let hit = false
            map.forEachFeatureAtPixel(event.pixel, (feature: any) => {
              const restaurantId = feature.get('restaurantId') as string | undefined
              if (restaurantId) {
                const restaurant = restaurantsRef.current.find((item) => item.id === restaurantId)
                if (restaurant) setSelectedRestaurant(restaurant)
                hit = true
              }
              return true
            })

            if (!hit && isPickingRef.current) {
              const coordinates = ol.proj.transform(event.coordinate, 'EPSG:3857', 'EPSG:4326')
              setPickedLocation({ latitude: coordinates[1], longitude: coordinates[0] })
              setIsPickingLocation(false)
              setIsFormOpen(true)
              setError('')
            }
          } catch (mapClickError) {
            setMapError(mapClickError instanceof Error ? mapClickError.message : '지도 클릭을 처리하지 못했어요.')
          }
        })

        resizeObserver = new ResizeObserver(() => map?.updateSize())
        resizeObserver.observe(mapElement.current)
        setMapError('')
        setIsMapReady(true)
        window.setTimeout(() => map?.updateSize(), 100)
      })
      .catch((loadError: Error) => {
        if (!isCancelled) setMapError(loadError.message)
      })

    return () => {
      isCancelled = true
      resizeObserver?.disconnect()
      if (map) map.setTarget(undefined)
      mapRef.current = null
      vectorSourceRef.current = null
      searchVectorSourceRef.current = null
    }
  // restaurantsRef is used in the event handler so map setup does not need to restart for each fetch.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const restaurantsRef = useRef(restaurants)
  useEffect(() => {
    restaurantsRef.current = restaurants
  }, [restaurants])

  useEffect(() => {
    if (!vectorSourceRef.current || !window.ol) return
    const ol = window.ol
    const source = vectorSourceRef.current
    source.clear()
        const features = restaurants.map((restaurant) => {
      const feature = new ol.Feature({
        geometry: new ol.geom.Point(
          ol.proj.transform([restaurant.longitude, restaurant.latitude], 'EPSG:4326', 'EPSG:3857'),
        ),
      })
      feature.set('restaurantId', restaurant.id)
      feature.setStyle(new ol.style.Style({
        image: new ol.style.Icon({
          src: `${import.meta.env.BASE_URL}penguin-logo.png`,
          scale: 0.085,
          anchor: [0.5, 1],
          anchorXUnits: 'fraction',
          anchorYUnits: 'fraction',
        }),
      }))
      return feature
    })
    source.addFeatures(features)
  }, [restaurants, isMapReady])

  useEffect(() => {
    if (!selectedRestaurant || !mapRef.current || !window.ol) return
    try {
      const center = window.ol.proj.transform(
        [selectedRestaurant.longitude, selectedRestaurant.latitude],
        'EPSG:4326',
        'EPSG:3857',
      )
      const map = mapRef.current
      if (typeof map.updateSize === 'function') map.updateSize()
      const view = map.getView()
      if (typeof view.animate === 'function') view.animate({ center, zoom: 15, duration: 650 })
      else {
        view.setCenter(center)
        view.setZoom(16)
      }
    } catch {
      setError('장소 정보는 열었지만 지도 이동에 실패했어요. 지도를 새로고침해 주세요.')
    }
  }, [selectedRestaurant, isMapReady])

  useEffect(() => {
    if (!selectedSearchPlace || !mapRef.current || !window.ol) return
    try {
      const center = window.ol.proj.transform(
        [selectedSearchPlace.longitude, selectedSearchPlace.latitude],
        'EPSG:4326',
        'EPSG:3857',
      )
      mapRef.current.getView().setCenter(center)
      mapRef.current.getView().setZoom(16)
    } catch {
      setPlaceSearchError('검색한 위치로 지도를 이동하지 못했어요. 다른 결과를 선택해 주세요.')
    }
  }, [selectedSearchPlace, isMapReady])

  useEffect(() => {
    if (!searchVectorSourceRef.current || !window.ol) return
    const source = searchVectorSourceRef.current
    source.clear()
    if (!selectedSearchPlace) return

    const ol = window.ol
    const feature = new ol.Feature({
      geometry: new ol.geom.Point(
        ol.proj.transform([selectedSearchPlace.longitude, selectedSearchPlace.latitude], 'EPSG:4326', 'EPSG:3857'),
      ),
    })
    feature.setStyle(new ol.style.Style({
      image: new ol.style.Circle({
        radius: 11,
        fill: new ol.style.Fill({ color: '#edc86d' }),
        stroke: new ol.style.Stroke({ color: '#161719', width: 3 }),
      }),
    }))
    source.addFeature(feature)
  }, [selectedSearchPlace, isMapReady])

  const handlePlaceSearch = async (event?: { preventDefault: () => void }) => {
    event?.preventDefault()
    const query = placeQuery.trim()
    if (!query) {
      setPlaceSearchError('찾을 음식점 이름이나 지역을 입력해 주세요.')
      return
    }
    if (!apiKey) {
      setPlaceSearchError('브이월드 인증키가 없어 장소를 검색할 수 없어요.')
      return
    }

    setIsSearchingPlaces(true)
    setPlaceSearchError('')
    setSearchResults([])
    setSelectedSearchPlace(null)
    try {
      const places = await searchVworldPlaces(query)
      setSearchResults(places)
      if (places.length > 0) {
        setSelectedSearchPlace(places[0])
      } else {
        setPlaceSearchError('검색 결과가 없어요. 음식점 이름이나 지역명을 바꿔 검색해 주세요.')
      }
    } catch (searchError) {
      setPlaceSearchError(searchError instanceof Error ? searchError.message : '장소 검색에 실패했어요.')
    } finally {
      setIsSearchingPlaces(false)
    }
  }

  const beginAddingRestaurant = () => {
    if (!userId) {
      onRequireSignIn()
      return
    }
    if (!apiKey || !mapRef.current) {
      setError('브이월드 인증키를 연결한 뒤 지도에서 위치를 선택할 수 있어요.')
      return
    }
    setSelectedRestaurant(null)
    setPickedLocation(null)
    setForm(emptyForm)
    setEvidenceFiles([])
    setRetainedEvidenceMedia([])
    setOriginalEvidenceMedia([])
    setEditingRestaurantId(null)
    setEditingContributionId(null)
    setExistingRestaurant(null)
    setAllowNewPlace(false)
    setIsPickingLocation(false)
    setIsFormOpen(true)
    setError('')
  }

  const beginAddingContribution = (restaurant: FanRestaurant) => {
    if (!userId) {
      onRequireSignIn()
      return
    }
    setSelectedRestaurant(restaurant)
    setExistingRestaurant(restaurant)
    setPickedLocation(null)
    setForm({ ...emptyForm, name: restaurant.name, address: restaurant.address })
    setEvidenceFiles([])
    setRetainedEvidenceMedia([])
    setOriginalEvidenceMedia([])
    setEditingRestaurantId(null)
    setEditingContributionId(null)
    setAllowNewPlace(false)
    setIsPickingLocation(false)
    setIsFormOpen(true)
    setError('')
  }

  const beginEditingRestaurant = (restaurant: FanRestaurant) => {
    if (!restaurant.is_owner || !userId) return
    setSelectedRestaurant(restaurant)
    setEditingRestaurantId(restaurant.id)
    setEditingContributionId(null)
    setExistingRestaurant(null)
    setPickedLocation({ latitude: restaurant.latitude, longitude: restaurant.longitude })
    setForm({ ...emptyForm, name: restaurant.name, address: restaurant.address, category: restaurant.category, description: restaurant.description })
    setEvidenceFiles([])
    setRetainedEvidenceMedia([])
    setOriginalEvidenceMedia([])
    setIsPickingLocation(false)
    setIsFormOpen(true)
    setError('')
  }

  const beginEditingContribution = (item: RestaurantContribution) => {
    if (!item.is_owner || !userId) return
    const restaurant = restaurants.find((place) => place.id === item.restaurant_id)
    if (!restaurant) return
    setSelectedRestaurant(restaurant)
    setExistingRestaurant(restaurant)
    setEditingRestaurantId(null)
    setEditingContributionId(item.id)
    setPickedLocation(null)
    setForm({ ...emptyForm, name: restaurant.name, address: restaurant.address, evidence: item.evidence, foods: item.foods })
    setEvidenceFiles([])
    setRetainedEvidenceMedia(item.media || [])
    setOriginalEvidenceMedia(item.media || [])
    setAllowNewPlace(false)
    setIsPickingLocation(false)
    setIsFormOpen(true)
    setError('')
  }

  const beginPickingLocation = () => {
    setIsFormOpen(false)
    setIsPickingLocation(true)
    setError('')
  }

  const useSearchResultLocation = () => {
    if (!selectedSearchPlace) return
    setPickedLocation({ latitude: selectedSearchPlace.latitude, longitude: selectedSearchPlace.longitude })
    setForm((previous) => ({
      ...previous,
      name: previous.name || selectedSearchPlace.title,
      address: previous.address || selectedSearchPlace.address,
    }))
    setIsPickingLocation(false)
    setIsFormOpen(true)
    setError('')
  }

  const cancelPickingLocation = () => {
    setIsPickingLocation(false)
    setIsFormOpen(true)
    setError('')
  }

  const cancelAddingRestaurant = () => {
    setIsPickingLocation(false)
    setIsFormOpen(false)
    setPickedLocation(null)
    setForm(emptyForm)
    setEvidenceFiles([])
    setRetainedEvidenceMedia([])
    setOriginalEvidenceMedia([])
    setExistingRestaurant(null)
    setAllowNewPlace(false)
    setEditingRestaurantId(null)
    setEditingContributionId(null)
  }

  const handleEvidenceFiles = (files: FileList | null) => {
    if (!files) return
    const additions = Array.from(files)
    const nextFiles = [...evidenceFiles]
    let validationMessage = ''
    for (const file of additions) {
      if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
        validationMessage = `${file.name}: 이미지나 동영상 파일만 첨부할 수 있어요.`
        continue
      }
      if (file.size > maxEvidenceFileSize) {
        validationMessage = `${file.name}: 파일 하나당 25MB까지 첨부할 수 있어요.`
        continue
      }
      if (nextFiles.length + retainedEvidenceMedia.length >= maxEvidenceFiles) {
        validationMessage = `첨부 파일은 최대 ${maxEvidenceFiles}개까지 올릴 수 있어요.`
        break
      }
      nextFiles.push(file)
    }
    setEvidenceFiles(nextFiles)
    setError(validationMessage)
  }

  const duplicateMatches = !existingRestaurant && !editingRestaurantId && !allowNewPlace && form.name.trim().length >= 2
    ? restaurants.filter((restaurant) => restaurant.id !== editingRestaurantId && normalizePlaceName(restaurant.name) === normalizePlaceName(form.name))
    : []

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!userId) {
      onRequireSignIn()
      return
    }
    if (!editingRestaurantId && !existingRestaurant && !pickedLocation) {
      setError('먼저 지도에서 맛집 위치를 선택해 주세요.')
      return
    }
    if (!editingRestaurantId && !form.evidence.trim() && evidenceFiles.length === 0 && retainedEvidenceMedia.length === 0) {
      setError('맛집 근거를 글로 적거나 사진·동영상을 첨부해 주세요.')
      return
    }

    setIsSaving(true)
    setError('')
    const client = getSupabaseClient()
    let restaurantId = existingRestaurant?.id
    let createdRestaurant = false
    const uploadedPaths: string[] = []

    try {
      if (editingRestaurantId) {
        const place = restaurants.find((item) => item.id === editingRestaurantId)
        if (!place?.is_owner) throw new Error('이 장소를 수정할 권한이 없어요.')
        const { data, error: updateError } = await client.from('fan_restaurants')
          .update({
            name: form.name.trim(),
            address: form.address.trim(),
            category: form.category,
            description: form.description.trim(),
            latitude: pickedLocation?.latitude ?? place.latitude,
            longitude: pickedLocation?.longitude ?? place.longitude,
          })
          .eq('id', editingRestaurantId).select('id').maybeSingle()
        if (updateError) throw updateError
        if (!data) throw new Error('맛집 정보를 수정하지 못했어요.')
        setIsSaving(false)
        cancelAddingRestaurant()
        await loadRestaurants()
        return
      }

      if (!restaurantId) {
        const { data: newRestaurant, error: restaurantError } = await client
          .from('fan_restaurants')
          .insert({
            user_id: userId,
            name: form.name.trim(),
            address: form.address.trim(),
            category: form.category,
            description: '',
            latitude: pickedLocation!.latitude,
            longitude: pickedLocation!.longitude,
          })
          .select('id')
          .single()
        if (restaurantError) throw restaurantError
        restaurantId = newRestaurant.id as string
        createdRestaurant = true
      }

      const media: EvidenceMedia[] = []
      for (const file of evidenceFiles) {
        const safeName = file.name.replace(/[^\p{L}\p{N}._-]/gu, '_')
        const path = `${userId}/${restaurantId}/${crypto.randomUUID()}-${safeName}`
        const { error: uploadError } = await client.storage.from(evidenceBucket).upload(path, file, {
          cacheControl: '3600',
          contentType: file.type,
          upsert: false,
        })
        if (uploadError) throw uploadError
        uploadedPaths.push(path)
        media.push({
          url: client.storage.from(evidenceBucket).getPublicUrl(path).data.publicUrl,
          name: file.name,
          type: file.type,
        })
      }

      const savedMedia = [...retainedEvidenceMedia, ...media]
      if (editingContributionId) {
        const { data, error: contributionError } = await client.from('fan_restaurant_contributions')
          .update({ evidence: form.evidence.trim(), foods: form.foods.trim(), media: savedMedia })
          .eq('id', editingContributionId).select('id').maybeSingle()
        if (contributionError) throw contributionError
        if (!data) throw new Error('추가 정보를 수정하지 못했어요.')
        const removedPaths = originalEvidenceMedia
          .filter((item) => !retainedEvidenceMedia.some((kept) => kept.url === item.url))
          .map((item) => evidenceStoragePath(item.url))
          .filter((path): path is string => Boolean(path))
        if (removedPaths.length) await client.storage.from(evidenceBucket).remove(removedPaths)
      } else {
        const { error: contributionError } = await client.from('fan_restaurant_contributions').insert({
          restaurant_id: restaurantId,
          user_id: userId,
          evidence: form.evidence.trim(),
          foods: form.foods.trim(),
          media: savedMedia,
        })
        if (contributionError) throw contributionError
      }

      setIsSaving(false)
      cancelAddingRestaurant()
      await Promise.all([loadRestaurants(), loadContributions()])
    } catch (saveError) {
      if (uploadedPaths.length > 0) await client.storage.from(evidenceBucket).remove(uploadedPaths)
      if (createdRestaurant && restaurantId) await client.from('fan_restaurants').delete().eq('id', restaurantId)
      setIsSaving(false)
      setError(`${editingRestaurantId ? '맛집 정보를 수정' : editingContributionId ? '추가 정보를 수정' : '맛집 정보를 저장'}하지 못했어요: ${saveError instanceof Error ? saveError.message : '다시 시도해 주세요.'}`)
    }
  }

  const handleDeleteContribution = async (item: RestaurantContribution) => {
    if (!userId || !item.is_owner || !window.confirm('이 맛집 추가 정보를 삭제할까요? 첨부 파일도 함께 삭제돼요.')) return
    setIsSaving(true)
    const client = getSupabaseClient()
    const { data, error: deleteError } = await client.from('fan_restaurant_contributions')
      .delete().eq('id', item.id).select('id').maybeSingle()
    if (deleteError || !data) {
      setError('맛집 추가 정보를 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.')
      setIsSaving(false)
      return
    }
    const paths = (item.media || []).map((media) => evidenceStoragePath(media.url)).filter((path): path is string => Boolean(path))
    if (paths.length) await client.storage.from(evidenceBucket).remove(paths)
    const remaining = contributions.filter((contribution) => contribution.restaurant_id === item.restaurant_id && contribution.id !== item.id)
    const restaurant = restaurants.find((place) => place.id === item.restaurant_id)
    if (remaining.length === 0 && restaurant?.is_owner) {
      const { data: removedPlace } = await client.from('fan_restaurants').delete().eq('id', restaurant.id).select('id').maybeSingle()
      if (removedPlace) setRestaurants((current) => current.filter((place) => place.id !== restaurant.id))
    }
    setContributions((current) => current.filter((contribution) => contribution.id !== item.id))
    setError('')
    setIsSaving(false)
  }

  const handleDeleteRestaurant = async (restaurant: FanRestaurant) => {
    if (!userId || !restaurant.is_owner) return
    const ownContributions = contributions.filter((item) => item.restaurant_id === restaurant.id)
    if (ownContributions.some((item) => !item.is_owner)) {
      setError('다른 팬이 추가한 정보가 있어 장소를 통째로 삭제할 수 없어요. 내 정보만 삭제할 수 있습니다.')
      return
    }
    if (!window.confirm('이 장소와 내가 등록한 추가 정보를 모두 삭제할까요? 되돌릴 수 없어요.')) return
    setIsSaving(true)
    const client = getSupabaseClient()
    const { data, error: deleteError } = await client.from('fan_restaurants')
      .delete().eq('id', restaurant.id).select('id').maybeSingle()
    if (deleteError || !data) {
      setError('장소를 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.')
      setIsSaving(false)
      return
    }
    const paths = ownContributions.flatMap((item) => item.media.map((media) => evidenceStoragePath(media.url)).filter((path): path is string => Boolean(path)))
    if (paths.length) await client.storage.from(evidenceBucket).remove(paths)
    setRestaurants((current) => current.filter((place) => place.id !== restaurant.id))
    setContributions((current) => current.filter((item) => item.restaurant_id !== restaurant.id))
    if (selectedRestaurant?.id === restaurant.id) setSelectedRestaurant(null)
    setError('')
    setIsSaving(false)
  }

  const filteredRestaurants = restaurants.filter((restaurant) => {
    const query = searchText.trim().toLocaleLowerCase('ko-KR')
    return !query || `${restaurant.name} ${restaurant.address} ${restaurant.category}`.toLocaleLowerCase('ko-KR').includes(query)
  })

  return (
    <section className="restaurant-map-page">
      <div className="restaurant-map-heading">
        <span className="section-label">FAN SPOT MAP</span>
        <h1>도경수 맛집 지도</h1>
        <p>좋아하는 마음으로 찾은 맛집과 덕질 코스를 팬들과 나눠요.</p>
      </div>

      <div className="restaurant-map-toolbar">
        <span>브이월드 2D 지도 · 팬 추천 장소</span>
        <div className="restaurant-map-toolbar-actions">
          <button type="button" onClick={beginAddingRestaurant}>
            {userId ? '+ 맛집 등록' : '로그인 후 맛집 등록'}
          </button>
        </div>
      </div>

      {error && <p className="restaurant-map-message" role="status">{error}</p>}
      {isPickingLocation && (
        <p className="restaurant-map-pick-hint">지도에서 장소를 눌러 위치를 지정해 주세요. <button type="button" onClick={cancelPickingLocation}>팝업으로 돌아가기</button></p>
      )}

      <div className="restaurant-map-layout">
        <div className="restaurant-map-main">
          <div className="restaurant-place-search">
            <form className="restaurant-place-search-form" onSubmit={handlePlaceSearch}>
              <input
                value={placeQuery}
                onChange={(event) => setPlaceQuery(event.target.value)}
                placeholder="음식점 이름이나 지역을 검색하세요"
                aria-label="브이월드 음식점 및 장소 검색"
              />
              <button type="button" onClick={(event) => void handlePlaceSearch(event)} disabled={isSearchingPlaces}>
                {isSearchingPlaces ? '검색 중…' : '지도 검색'}
              </button>
            </form>
            {placeSearchError && <p className="restaurant-place-search-message" role="status">{placeSearchError}</p>}
            {searchResults.length > 0 && (
              <div className="restaurant-place-search-results" aria-label="브이월드 검색 결과">
                {searchResults.map((place) => (
                  <button
                    className={selectedSearchPlace?.id === place.id ? 'is-selected' : ''}
                    type="button"
                    key={place.id}
                    onClick={() => {
                      setSelectedSearchPlace(place)
                      if (isPickingLocation) {
                        setPickedLocation({ latitude: place.latitude, longitude: place.longitude })
                        setForm((previous) => ({
                          ...previous,
                          name: previous.name || place.title,
                          address: previous.address || place.address,
                        }))
                        setIsPickingLocation(false)
                        setIsFormOpen(true)
                      }
                    }}
                  >
                    <strong>{place.title}</strong>
                    <span>{[place.category, place.address].filter(Boolean).join(' · ')}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="restaurant-map-stage">
            <div className={`restaurant-map-canvas${isPickingLocation ? ' is-picking' : ''}`} ref={mapElement} aria-label="브이월드 맛집 지도">
              {mapError && (
                <div className="restaurant-map-key-notice">
                  <span aria-hidden="true">⌖</span>
                  <h2>브이월드 지도를 연결해 주세요</h2>
                  <p>{mapError}</p>
                  <a href="https://www.vworld.kr/dev/v4dv_opn2dmap2guide_s001.do" target="_blank" rel="noreferrer">브이월드 API 안내 ↗</a>
                </div>
              )}
            </div>
            {selectedRestaurant && !isFormOpen && !isPickingLocation && (
              <section className="restaurant-map-detail-popup" aria-label={`${selectedRestaurant.name} 맛집 정보`} onMouseDown={(event) => event.stopPropagation()}>
                <div className="restaurant-map-detail-heading">
                  <div><span className="section-label">FAN SPOT</span><h2>{selectedRestaurant.name}</h2></div>
                  <button type="button" onClick={() => setSelectedRestaurant(null)} aria-label="맛집 정보 닫기">×</button>
                </div>
                {selectedRestaurant.address && <p className="restaurant-map-detail-address">{selectedRestaurant.address}</p>}
                {selectedRestaurant.is_owner && <div className="restaurant-owner-actions"><button type="button" onClick={() => beginEditingRestaurant(selectedRestaurant)}>내 장소 수정</button><button className="restaurant-owner-delete" type="button" onClick={() => void handleDeleteRestaurant(selectedRestaurant)}>내 장소 삭제</button></div>}
                <button className="restaurant-contribution-add" type="button" onClick={() => beginAddingContribution(selectedRestaurant)}>
                  + 이 가게 정보 추가
                </button>
                <ContributionHistory
                  items={contributions.filter((item) => item.restaurant_id === selectedRestaurant.id)}
                  emptyText="아직 이 가게에 등록된 추가 정보가 없어요."
                  onEdit={beginEditingContribution}
                  onDelete={(item) => void handleDeleteContribution(item)}
                />
              </section>
            )}
          </div>

          {isFormOpen && (
            <div className="restaurant-form-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) cancelAddingRestaurant() }}>
            <form className="restaurant-form" role="dialog" aria-modal="true" aria-labelledby="restaurant-form-title" onSubmit={handleSubmit}>
              <div className="restaurant-form-heading">
                <div>
                  <span className="section-label">ADD A FAN SPOT</span>
                  <h2 id="restaurant-form-title">{editingRestaurantId ? '맛집 정보 수정' : editingContributionId ? '추가 정보 수정' : '맛집 정보 등록'}</h2>
                </div>
                <button type="button" onClick={cancelAddingRestaurant} aria-label="등록 취소">×</button>
              </div>
              {editingRestaurantId ? (
                <div className="restaurant-location-picker">
                  <p className="restaurant-picked-coordinates">장소의 이름과 위치를 수정합니다.</p>
                  <div><button type="button" onClick={beginPickingLocation}>지도에서 위치 변경</button></div>
                </div>
              ) : existingRestaurant ? (
                <div className="restaurant-selected-duplicate">
                  <strong>기존 맛집에 추가 정보를 등록합니다</strong>
                  <span>{existingRestaurant.name}{existingRestaurant.address ? ` · ${existingRestaurant.address}` : ''}</span>
                  <button type="button" onClick={() => { setExistingRestaurant(null); setForm(emptyForm); setAllowNewPlace(false) }}>다른 장소로 등록</button>
                </div>
              ) : (
                <div className="restaurant-location-picker">
                  {pickedLocation ? (
                    <p className="restaurant-picked-coordinates">위치 선택 완료 · {pickedLocation.latitude.toFixed(5)}, {pickedLocation.longitude.toFixed(5)}</p>
                  ) : (
                    <p className="restaurant-picked-coordinates">지도 검색 결과를 사용하거나 지도에서 위치를 선택해 주세요.</p>
                  )}
                  <div>
                    {selectedSearchPlace && <button type="button" onClick={useSearchResultLocation}>검색한 위치 사용</button>}
                    <button type="button" onClick={beginPickingLocation}>{pickedLocation ? '지도에서 위치 다시 선택' : '지도에서 위치 선택'}</button>
                  </div>
                </div>
              )}
              <label>맛집명<input required maxLength={100} disabled={Boolean(editingContributionId)} value={form.name} onChange={(event) => { setForm({ ...form, name: event.target.value }); setExistingRestaurant(null); setAllowNewPlace(false) }} placeholder="예: 경수가 방문한 식당" /></label>
              {!existingRestaurant && duplicateMatches.length > 0 && (
                <div className="restaurant-duplicate-matches">
                  <strong>같은 이름의 장소가 이미 등록되어 있어요</strong>
                  <p>주소를 확인해 같은 가게라면 기존 등록에 추가 정보를 남겨 주세요.</p>
                  {duplicateMatches.map((place) => (
                    <button type="button" key={place.id} onClick={() => {
                      setExistingRestaurant(place)
                      setSelectedRestaurant(place)
                      setPickedLocation(null)
                      setForm({ ...emptyForm, name: place.name, address: place.address })
                    }}>
                      <b>{place.name}</b><span>{place.address || '주소 정보 없음'}</span>
                      <small>기여 {contributions.filter((item) => item.restaurant_id === place.id).length}건 · 이 장소에 추가</small>
                    </button>
                  ))}
                  <button className="restaurant-duplicate-new" type="button" onClick={() => setAllowNewPlace(true)}>다른 지점이에요 · 새 장소 등록</button>
                </div>
              )}
              {!existingRestaurant && <label>주소 (선택)<input maxLength={250} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} placeholder="동네나 도로명 주소" /></label>}
              {!existingRestaurant && !editingContributionId && <label>장소 종류<select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value as RestaurantCategory })}><option>맛집</option><option>카페</option><option>팝업스토어</option><option>기타</option></select></label>}
              {existingRestaurant && (
                <section className="restaurant-duplicate-history">
                  <h3>이 가게에 등록된 팬들의 정보</h3>
                  <ContributionHistory
                    items={contributions.filter((item) => item.restaurant_id === existingRestaurant.id)}
                    emptyText="아직 등록된 추가 정보가 없어요. 첫 정보를 남겨 주세요."
                    onEdit={beginEditingContribution}
                    onDelete={(item) => void handleDeleteContribution(item)}
                  />
                </section>
              )}
              {editingRestaurantId ? (
                <label>장소 설명<textarea rows={3} maxLength={1200} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="이 장소에 관한 설명을 적어 주세요." /></label>
              ) : <>
              <label>맛집 근거 (싸인, 언급한 내용 등)<textarea rows={3} maxLength={1200} value={form.evidence} onChange={(event) => setForm({ ...form, evidence: event.target.value })} placeholder="예: 가게에서 싸인을 발견했어요 / 방송에서 언급했어요." /></label>
              <label className="restaurant-file-label">근거 사진·동영상 (선택)<input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime" multiple disabled={isSaving || retainedEvidenceMedia.length + evidenceFiles.length >= maxEvidenceFiles} onChange={(event) => { handleEvidenceFiles(event.currentTarget.files); event.currentTarget.value = '' }} /></label>
              <p className="restaurant-file-help">최대 {maxEvidenceFiles}개, 파일 하나당 25MB까지 첨부할 수 있어요.</p>
              {retainedEvidenceMedia.map((media) => <div className="restaurant-retained-media" key={media.url}><a href={media.url} target="_blank" rel="noreferrer">기존 첨부 · {media.name}</a><button type="button" disabled={isSaving} onClick={() => setRetainedEvidenceMedia((current) => current.filter((item) => item.url !== media.url))}>삭제</button></div>)}
              {evidenceFiles.length > 0 && (
                <ul className="restaurant-selected-files">
                  {evidenceFiles.map((file, index) => (
                    <li key={`${file.name}-${file.lastModified}-${index}`}>
                      <span>{file.type.startsWith('video/') ? '동영상' : '사진'} · {file.name} ({(file.size / 1024 / 1024).toFixed(1)}MB)</span>
                      <button type="button" onClick={() => setEvidenceFiles(evidenceFiles.filter((_, fileIndex) => fileIndex !== index))} aria-label={`${file.name} 첨부 취소`}>삭제</button>
                    </li>
                  ))}
                </ul>
              )}
              <label>경수가 먹은 음식 (선택)<textarea rows={2} maxLength={500} value={form.foods} onChange={(event) => setForm({ ...form, foods: event.target.value })} placeholder="알고 있다면 적어 주세요." /></label>
              </>}
              <p className="restaurant-form-safety">개인 연락처 등 민감한 정보는 입력하지 말아 주세요.</p>
              {error && <p className="restaurant-form-error" role="alert">{error}</p>}
              <button className="restaurant-form-submit" type="submit" disabled={isSaving || (!editingRestaurantId && !existingRestaurant && !pickedLocation)}>{isSaving ? '저장 중…' : editingRestaurantId ? '맛집 수정 완료' : editingContributionId ? '추가 정보 수정하기' : existingRestaurant ? '추가 정보 등록하기' : '맛집 등록하기'}</button>
            </form>
            </div>
          )}
        </div>

        <aside className="restaurant-map-sidebar">
          <div className="restaurant-list-heading">
            <div><span className="section-label">FAN PICKS</span><h2>팬 추천 장소</h2></div>
            <span>{filteredRestaurants.length}</span>
          </div>
          <input className="restaurant-map-search" value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="등록된 팬 추천 장소 검색" aria-label="등록된 팬 추천 장소 검색" />
          {isLoading ? (
            <p className="restaurant-list-empty">장소를 불러오는 중이에요…</p>
          ) : filteredRestaurants.length === 0 ? (
            <div className="restaurant-list-empty"><span aria-hidden="true">✦</span><p>{restaurants.length ? '검색 결과가 없어요.' : '아직 등록된 장소가 없어요.'}</p></div>
          ) : (
            <div className="restaurant-list">
              {filteredRestaurants.map((restaurant) => (
                <button className={`restaurant-list-card${selectedRestaurant?.id === restaurant.id ? ' is-selected' : ''}`} type="button" key={restaurant.id} onClick={() => setSelectedRestaurant(restaurant)}>
                  <span className="restaurant-category">{restaurant.category}</span>
                  <strong>{restaurant.name}</strong>
                  {restaurant.address && <span className="restaurant-address">{restaurant.address}</span>}
                  {(restaurant.evidence || restaurant.description) && <span className="restaurant-description">근거 · {restaurant.evidence || restaurant.description}</span>}
                  {restaurant.foods && <span className="restaurant-description">경수가 먹은 음식 · {restaurant.foods}</span>}
                </button>
              ))}
            </div>
          )}
          {selectedRestaurant && (
            <section className="restaurant-sidebar-history">
              <h3>{selectedRestaurant.name} 등록 기록</h3>
              {selectedRestaurant.is_owner && <div className="restaurant-owner-actions"><button type="button" onClick={() => beginEditingRestaurant(selectedRestaurant)}>내 장소 수정</button><button className="restaurant-owner-delete" type="button" onClick={() => void handleDeleteRestaurant(selectedRestaurant)}>내 장소 삭제</button></div>}
              <button className="restaurant-contribution-add" type="button" onClick={() => beginAddingContribution(selectedRestaurant)}>
                + 이 가게 정보 추가
              </button>
              <ContributionHistory
                items={contributions.filter((item) => item.restaurant_id === selectedRestaurant.id)}
                emptyText="아직 등록된 추가 정보가 없어요."
                onEdit={beginEditingContribution}
                onDelete={(item) => void handleDeleteContribution(item)}
              />
            </section>
          )}
        </aside>
      </div>

      <p className="restaurant-map-attribution">지도 데이터 제공: 브이월드 · 장소 정보는 팬 커뮤니티의 추천으로 등록됩니다.</p>
    </section>
  )
}

export default RestaurantMap
