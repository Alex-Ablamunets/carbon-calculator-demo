import { useEffect, useMemo, useRef, useState } from 'react'
// eslint-disable-next-line no-unused-vars -- session persistence next
import { supabase } from './supabaseClient'

const CATEGORIES = [
  {
    id: 'purchased_goods',
    title: 'Purchased Goods & Services',
    description: 'Scope 3, Category 1 — Spend-based method',
  },
  {
    id: 'business_travel',
    title: 'Business Travel',
    description: 'Scope 3, Category 6 — Activity-based method',
  },
]

const REPORTING_YEARS = ['2024', '2025', '2026']
const REPORTING_PERIODS = ['Q1', 'Q2', 'Q3', 'Q4', 'Full Year']

const LINE_ITEM_CATEGORIES = [
  'Food & Beverage',
  'Signage & Print',
  'Office Supplies',
  'Software & IT',
  'Consulting & Professional Services',
  'Other',
]

const TRAVEL_TYPES = ['Flight', 'Car/Taxi', 'Rail', 'Lodging']
const FLIGHT_CLASSES = ['Economy', 'Premium Economy', 'Business', 'First Class']
const CAR_VEHICLE_TYPES = ['Gasoline', 'Electric (EV)', 'Hybrid']

function createEmptyPurchasedGoodsItem() {
  return {
    id: crypto.randomUUID(),
    itemName: '',
    category: LINE_ITEM_CATEGORIES[0],
    description: '',
    quantity: '',
    spendAmount: '',
    vendor: '',
    purchaseDate: '',
  }
}

function createEmptyBusinessTravelItem() {
  return {
    id: crypto.randomUUID(),
    travelType: TRAVEL_TYPES[0],
    tripPurpose: '',
    travelerName: '',
    origin: '',
    destination: '',
    travelDate: '',
    travelClass: FLIGHT_CLASSES[0],
    vehicleType: CAR_VEHICLE_TYPES[0],
    distanceMiles: '',
    nights: '',
    spendAmount: '',
  }
}

function parseSpendUsd(value) {
  const n = Number.parseFloat(String(value).replace(/,/g, ''))
  return Number.isFinite(n) && n >= 0 ? n : 0
}

function hasNonNegativeNumber(value) {
  const n = Number.parseFloat(String(value).trim())
  return Number.isFinite(n) && n >= 0
}

function isRequiredFieldMissing(item, calculatorType, fieldName) {
  if (calculatorType === 'business_travel') {
    if (fieldName === 'travelType') return !item.travelType?.trim()
    if (fieldName === 'travelerName') return !item.travelerName?.trim()
    if (fieldName === 'origin') return !item.origin?.trim()
    if (fieldName === 'destination') return !item.destination?.trim()
    if (fieldName === 'travelDate') return !item.travelDate?.trim()
    if (fieldName === 'distanceMiles') return !hasNonNegativeNumber(item.distanceMiles)
    if (fieldName === 'nights') return !hasNonNegativeNumber(item.nights)
    if (fieldName === 'spendAmount') return !hasNonNegativeNumber(item.spendAmount)
    return false
  }

  if (fieldName === 'itemName') return !item.itemName?.trim()
  if (fieldName === 'category') return !item.category?.trim()
  if (fieldName === 'spendAmount') return !hasNonNegativeNumber(item.spendAmount)
  if (fieldName === 'vendor') return !item.vendor?.trim()
  if (fieldName === 'purchaseDate') return !item.purchaseDate?.trim()
  return false
}

function isLineItemComplete(item, calculatorType) {
  if (calculatorType === 'business_travel') {
    const hasBaseRequiredFields = Boolean(
      item.travelType?.trim() &&
        item.travelerName?.trim() &&
        item.origin?.trim() &&
        item.destination?.trim() &&
        item.travelDate?.trim(),
    )

    if (!hasBaseRequiredFields) return false

    if (item.travelType === 'Flight') {
      return Boolean(item.travelClass?.trim() && hasNonNegativeNumber(item.distanceMiles))
    }

    if (item.travelType === 'Car/Taxi' || item.travelType === 'Rail') {
      return hasNonNegativeNumber(item.distanceMiles)
    }

    if (item.travelType === 'Lodging') {
      return hasNonNegativeNumber(item.nights) && hasNonNegativeNumber(item.spendAmount)
    }

    return false
  }

  const spendAmount = String(item.spendAmount ?? '').trim()
  const spendValue = Number.parseFloat(spendAmount)

  return Boolean(
    item.itemName?.trim() &&
      item.category?.trim() &&
      spendAmount &&
      Number.isFinite(spendValue) &&
      spendValue >= 0 &&
      item.vendor?.trim() &&
      item.purchaseDate?.trim(),
  )
}

function lineItemEmissionsMt(item, calculatorType, emissionFactorsByCategory) {
  if (calculatorType === 'business_travel') {
    if (item.travelType === 'Flight') {
      const distance = Number.parseFloat(String(item.distanceMiles).trim())
      const subcategory = `Flight - ${item.travelClass}`
      const factor = emissionFactorsByCategory[subcategory] ?? 0
      return (Number.isFinite(distance) && distance >= 0 ? distance : 0) * factor
    }

    if (item.travelType === 'Car/Taxi') {
      const distance = Number.parseFloat(String(item.distanceMiles).trim())
      const vehicleType = item.vehicleType || CAR_VEHICLE_TYPES[0]
      const subcategory = `Car/Taxi - ${vehicleType}`
      const factor = emissionFactorsByCategory[subcategory] ?? 0
      return (Number.isFinite(distance) && distance >= 0 ? distance : 0) * factor
    }

    if (item.travelType === 'Rail') {
      const distance = Number.parseFloat(String(item.distanceMiles).trim())
      const factor = emissionFactorsByCategory.Rail ?? 0
      return (Number.isFinite(distance) && distance >= 0 ? distance : 0) * factor
    }

    if (item.travelType === 'Lodging') {
      const factor = emissionFactorsByCategory.Hotel ?? 0
      return parseSpendUsd(item.spendAmount) * factor
    }

    return 0
  }

  const factor = emissionFactorsByCategory[item.category] ?? 0
  return parseSpendUsd(item.spendAmount) * factor
}

function formatMtCo2e(value) {
  if (!Number.isFinite(value)) return '0.0000'
  return value.toLocaleString(undefined, {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  })
}

function App() {
  const [view, setView] = useState('home')
  const [selectedCategory, setSelectedCategory] = useState(null)
  const [clientName, setClientName] = useState('')
  const [reportingYear, setReportingYear] = useState('2026')
  const [reportingPeriod, setReportingPeriod] = useState('Q1')
  const [preparerName, setPreparerName] = useState('')

  const [lineItems, setLineItems] = useState([])
  const [emissionFactorsByCategory, setEmissionFactorsByCategory] = useState({})
  const [sessionMeta, setSessionMeta] = useState(null)
  const [savedSession, setSavedSession] = useState(null)
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false)
  const pendingLeaveActionRef = useRef(null)
  const skipNavigationGuardRef = useRef(false)

  const totalEmissionsMt = useMemo(
    () =>
      lineItems.reduce(
        (sum, item) =>
          sum +
          lineItemEmissionsMt(
            item,
            sessionMeta?.calculatorType,
            emissionFactorsByCategory,
          ),
        0,
      ),
    [lineItems, sessionMeta, emissionFactorsByCategory],
  )
  const canSaveSession = useMemo(
    () =>
      lineItems.length > 0 &&
      lineItems.every((item) =>
        isLineItemComplete(item, sessionMeta?.calculatorType),
      ),
    [lineItems, sessionMeta],
  )
  const hasUnsavedLineItemChanges = useMemo(
    () => view === 'lineItems' && lineItems.length > 0,
    [view, lineItems],
  )

  function requestLeaveLineItems(onLeave) {
    if (!hasUnsavedLineItemChanges) {
      onLeave()
      return
    }
    pendingLeaveActionRef.current = onLeave
    setShowLeaveConfirm(true)
  }

  function handleStayOnPage() {
    pendingLeaveActionRef.current = null
    setShowLeaveConfirm(false)
  }

  function handleConfirmLeave() {
    const onLeave = pendingLeaveActionRef.current
    pendingLeaveActionRef.current = null
    setShowLeaveConfirm(false)
    if (onLeave) onLeave()
  }

  useEffect(() => {
    async function fetchEmissionFactors() {
      if (view !== 'lineItems' || !sessionMeta?.calculatorType) {
        return
      }

      const isBusinessTravel = sessionMeta.calculatorType === 'business_travel'
      const factorQuery = supabase
        .from('emission_factors')
        .select('category,subcategory,factor_value')

      const { data, error } = isBusinessTravel
        ? await factorQuery.eq('category', 'Business Travel')
        : await factorQuery

      if (error) {
        console.error('Failed to load emission factors:', error)
        setEmissionFactorsByCategory({})
        return
      }

      const factors = (data || []).reduce((acc, row) => {
        const factorValue = Number.parseFloat(row.factor_value)
        if (!Number.isFinite(factorValue)) return acc

        if (isBusinessTravel) {
          if (row.subcategory) {
            acc[row.subcategory] = factorValue
          }
          return acc
        }

        if (row.category) {
          acc[row.category] = factorValue
        }
        return acc
      }, {})

      setEmissionFactorsByCategory(factors)
    }

    fetchEmissionFactors()
  }, [view, sessionMeta])

  useEffect(() => {
    if (!hasUnsavedLineItemChanges) return

    function handleBeforeUnload(e) {
      e.preventDefault()
      e.returnValue = ''
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [hasUnsavedLineItemChanges])

  useEffect(() => {
    if (view !== 'lineItems') return

    window.history.pushState({ lineItemsGuard: true }, '')

    function handlePopState() {
      if (skipNavigationGuardRef.current) {
        skipNavigationGuardRef.current = false
        return
      }

      if (!hasUnsavedLineItemChanges) return

      window.history.pushState({ lineItemsGuard: true }, '')
      pendingLeaveActionRef.current = () => {
        skipNavigationGuardRef.current = true
        window.history.back()
      }
      setShowLeaveConfirm(true)
    }

    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('popstate', handlePopState)
    }
  }, [view, hasUnsavedLineItemChanges])

  function openCategory(category) {
    setSelectedCategory(category)
    setView('form')
  }

  function backToHome() {
    requestLeaveLineItems(() => {
      setView('home')
      setSelectedCategory(null)
    })
  }

  function backFromLineItemsToForm() {
    requestLeaveLineItems(() => setView('form'))
  }

  function handleStartSession(e) {
    e.preventDefault()
    if (!selectedCategory) return

    const metadata = {
      calculatorType: selectedCategory.id,
      calculatorTitle: selectedCategory.title,
      clientName,
      reportingYear,
      reportingPeriod,
      preparerName,
    }

    console.log('Session metadata:', metadata)

    setSessionMeta(metadata)
    setLineItems(
      selectedCategory.id === 'business_travel'
        ? [createEmptyBusinessTravelItem()]
        : [],
    )
    setSaveError('')
    setView('lineItems')
  }

  function startQuickDemo() {
    const businessTravelCategory = CATEGORIES.find(
      (cat) => cat.id === 'business_travel',
    )
    if (!businessTravelCategory) return

    const metadata = {
      calculatorType: businessTravelCategory.id,
      calculatorTitle: businessTravelCategory.title,
      clientName: 'Conference Demo',
      reportingYear: '2026',
      reportingPeriod: 'Q2',
      preparerName: 'Alex A',
    }

    setSelectedCategory(businessTravelCategory)
    setClientName(metadata.clientName)
    setReportingYear(metadata.reportingYear)
    setReportingPeriod(metadata.reportingPeriod)
    setPreparerName(metadata.preparerName)
    setSessionMeta(metadata)
    setLineItems([createEmptyBusinessTravelItem()])
    setSaveError('')
    setView('lineItems')
  }

  function addLineItem() {
    setLineItems((rows) => [
      ...rows,
      sessionMeta?.calculatorType === 'business_travel'
        ? createEmptyBusinessTravelItem()
        : createEmptyPurchasedGoodsItem(),
    ])
  }

  function updateLineItem(id, patch) {
    setLineItems((rows) =>
      rows.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    )
  }

  function removeLineItem(id) {
    setLineItems((rows) => rows.filter((row) => row.id !== id))
  }

  async function handleSaveSession() {
    if (!sessionMeta) return

    setIsSaving(true)
    setSaveError('')

    try {
      const sessionPayload = {
        client_name: sessionMeta.clientName,
        reporting_year: sessionMeta.reportingYear,
        reporting_period: sessionMeta.reportingPeriod,
        category: sessionMeta.calculatorTitle,
        preparer_name: sessionMeta.preparerName,
        total_emissions_mtco2e: totalEmissionsMt,
        created_at: new Date().toISOString(),
      }

      const { data: sessionRow, error: sessionError } = await supabase
        .from('sessions')
        .insert(sessionPayload)
        .select('id')
        .single()

      if (sessionError) throw sessionError
      if (!sessionRow?.id) {
        throw new Error('Session save failed: missing session id.')
      }

      if (lineItems.length > 0) {
        const isBusinessTravel = sessionMeta.calculatorType === 'business_travel'
        const itemPayload = isBusinessTravel
          ? lineItems.map((row) => ({
              session_id: sessionRow.id,
              travel_type: row.travelType,
              trip_purpose: row.tripPurpose || null,
              traveler_name: row.travelerName,
              origin: row.origin,
              destination: row.destination,
              travel_date: row.travelDate || null,
              travel_class: row.travelType === 'Flight' ? row.travelClass : null,
              distance_miles:
                row.travelType !== 'Lodging' && String(row.distanceMiles).trim()
                  ? Number.parseFloat(row.distanceMiles)
                  : null,
              nights:
                row.travelType === 'Lodging' && String(row.nights).trim()
                  ? Number.parseFloat(row.nights)
                  : null,
              spend_amount_usd:
                row.travelType === 'Lodging' ? parseSpendUsd(row.spendAmount) : null,
              vehicle_type: row.travelType === 'Car/Taxi' ? row.vehicleType || CAR_VEHICLE_TYPES[0] : null,
              emissions_mtco2e: lineItemEmissionsMt(
                row,
                sessionMeta.calculatorType,
                emissionFactorsByCategory,
              ),
            }))
          : lineItems.map((row) => ({
              session_id: sessionRow.id,
              item_name: row.itemName,
              category: row.category,
              description: row.description,
              quantity: row.quantity ? Number.parseFloat(row.quantity) : null,
              spend_amount_usd: parseSpendUsd(row.spendAmount),
              vendor: row.vendor,
              purchase_date: row.purchaseDate || null,
              emissions_mtco2e: lineItemEmissionsMt(
                row,
                sessionMeta.calculatorType,
                emissionFactorsByCategory,
              ),
            }))

        const { error: itemsError } = await supabase
          .from(
            isBusinessTravel ? 'business_travel_items' : 'purchased_goods_items',
          )
          .insert(itemPayload)

        if (itemsError) throw itemsError
      }

      setSavedSession({
        id: sessionRow.id,
        ...sessionMeta,
        totalEmissionsMtCo2e: totalEmissionsMt,
      })
      setView('confirmation')
    } catch (error) {
      setSaveError(error.message || 'Failed to save session.')
    } finally {
      setIsSaving(false)
    }
  }

  function startNewSession() {
    setView('home')
    setSelectedCategory(null)
    setClientName('')
    setReportingYear('2026')
    setReportingPeriod('Q1')
    setPreparerName('')
    setLineItems([])
    setSessionMeta(null)
    setSavedSession(null)
    setSaveError('')
  }

  const mainMaxWidth =
    view === 'lineItems' || view === 'confirmation'
      ? 'max-w-6xl'
      : 'max-w-3xl'

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 antialiased [&_.text-xs]:text-sm [&_button]:min-h-[44px]">
      <header className="border-b border-slate-200 bg-white">
        <div className={`mx-auto ${mainMaxWidth} px-6 py-10`}>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-slate-900">
            <span aria-hidden="true">🍃</span>
            <span>Travel and Events Carbon Calculator</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Scope 3 Emissions Calculator
          </p>
        </div>
      </header>

      <main className={`mx-auto ${mainMaxWidth} px-6 py-10`}>
        {view === 'home' && (
          <>
            <p className="mb-6 text-sm text-slate-600">
              Choose a calculator to begin a new session.
            </p>
            <div className="grid gap-4 md:grid-cols-2">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => openCategory(cat)}
                  className="group flex min-h-[44px] flex-col rounded-xl border border-slate-200 bg-white p-6 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-slate-400 focus:ring-offset-2"
                >
                  <span className="text-base font-medium text-slate-900 group-hover:text-slate-800">
                    {cat.title}
                  </span>
                  <span className="mt-2 text-sm leading-relaxed text-slate-600">
                    {cat.description}
                  </span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={startQuickDemo}
              className="mt-5 min-h-[44px] w-full rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800 transition hover:bg-emerald-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
            >
              Quick Demo — Calculate Travel Emissions
            </button>
          </>
        )}

        {view === 'form' && selectedCategory && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <button
              type="button"
              onClick={backToHome}
              className="mb-6 w-full text-left text-sm font-medium text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline md:w-auto"
            >
              ← Back
            </button>
            <h2 className="text-lg font-semibold text-slate-900">
              {selectedCategory.title}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {selectedCategory.description}
            </p>

            <form onSubmit={handleStartSession} className="mt-8 space-y-5">
              <div>
                <label
                  htmlFor="clientName"
                  className="block text-sm font-medium text-slate-700"
                >
                  Client name
                </label>
                <input
                  id="clientName"
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  required
                  autoComplete="organization"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                  placeholder="Acme Corporation"
                />
              </div>

              <div className="grid gap-5 md:grid-cols-2">
                <div>
                  <label
                    htmlFor="reportingYear"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Reporting year
                  </label>
                  <select
                    id="reportingYear"
                    value={reportingYear}
                    onChange={(e) => setReportingYear(e.target.value)}
                    required
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                  >
                    {REPORTING_YEARS.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="reportingPeriod"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Reporting period
                  </label>
                  <select
                    id="reportingPeriod"
                    value={reportingPeriod}
                    onChange={(e) => setReportingPeriod(e.target.value)}
                    required
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                  >
                    {REPORTING_PERIODS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="preparerName"
                  className="block text-sm font-medium text-slate-700"
                >
                  Preparer name
                </label>
                <input
                  id="preparerName"
                  type="text"
                  value={preparerName}
                  onChange={(e) => setPreparerName(e.target.value)}
                  required
                  autoComplete="name"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                  placeholder="Jane Smith"
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  className="min-h-[44px] w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2 md:w-auto md:min-w-[10rem]"
                >
                  Start Session
                </button>
              </div>
            </form>
          </div>
        )}

        {view === 'lineItems' && sessionMeta && (
          <div className="space-y-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={backFromLineItemsToForm}
                className="min-h-[44px] w-full text-left text-sm font-medium text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline md:w-auto"
              >
                ← Edit session details
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 border-l-4 border-l-blue-400 bg-blue-100 p-6 shadow-sm">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-blue-800">
                Session summary
              </h2>
              <dl className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
                <div>
                  <dt className="text-xs font-medium text-slate-500">
                    Client
                  </dt>
                  <dd className="mt-0.5 text-sm font-medium text-slate-900">
                    {sessionMeta.clientName || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">
                    Reporting year
                  </dt>
                  <dd className="mt-0.5 text-sm font-medium text-slate-900">
                    {sessionMeta.reportingYear}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">
                    Period
                  </dt>
                  <dd className="mt-0.5 text-sm font-medium text-slate-900">
                    {sessionMeta.reportingPeriod}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-500">
                    Preparer
                  </dt>
                  <dd className="mt-0.5 text-sm font-medium text-slate-900">
                    {sessionMeta.preparerName || '—'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-lg font-semibold text-slate-900">
                {sessionMeta.calculatorType === 'business_travel'
                  ? 'Travel entries'
                  : 'Line items'}
              </h3>
            </div>

            {saveError && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {saveError}
              </p>
            )}

            {lineItems.length === 0 && (
              <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-600">
                {sessionMeta.calculatorType === 'business_travel'
                  ? 'No travel entries yet. Click "Add Travel Entry" to begin.'
                  : 'No line items yet. Click "Add Line Item" to begin.'}
              </p>
            )}

            <ul className="space-y-4">
              {lineItems.map((item, index) => {
                const rowEmissions = lineItemEmissionsMt(
                  item,
                  sessionMeta.calculatorType,
                  emissionFactorsByCategory,
                )
                const isRequiredMissing = (fieldName) =>
                  isRequiredFieldMissing(
                    item,
                    sessionMeta.calculatorType,
                    fieldName,
                  )
                return (
                  <li
                    key={item.id}
                    className={`min-w-0 overflow-hidden rounded-xl border border-slate-200 border-l-4 bg-white p-5 shadow-sm sm:p-6 ${
                      sessionMeta.calculatorType === 'business_travel'
                        ? 'border-l-blue-400'
                        : 'border-l-emerald-400'
                    }`}
                  >
                    <div className="mb-4 flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-sm font-medium text-slate-700">
                        {sessionMeta.calculatorType === 'business_travel'
                          ? `Travel Entry ${index + 1}`
                          : `Item ${index + 1}`}
                      </span>
                      <div className="flex flex-wrap items-center gap-3 sm:justify-end">
                        <span className="text-sm text-slate-600">
                          Emissions:{' '}
                          <span className="font-semibold tabular-nums text-slate-900">
                            {formatMtCo2e(rowEmissions)} mtCO2e
                          </span>
                        </span>
                      </div>
                    </div>

                    {sessionMeta.calculatorType === 'business_travel' ? (
                      <div className="grid min-w-0 gap-4 md:grid-cols-2 [&>div]:min-w-0 [&_input]:min-w-0 [&_input]:max-w-full [&_select]:min-w-0 [&_select]:max-w-full">
                        <div>
                          <label
                            className="block text-xs font-medium text-slate-600"
                            htmlFor={`travelType-${item.id}`}
                          >
                            Travel type
                          </label>
                          <select
                            id={`travelType-${item.id}`}
                            value={item.travelType}
                            onChange={(e) =>
                              updateLineItem(item.id, {
                                travelType: e.target.value,
                              })
                            }
                            className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-1 ${
                              isRequiredMissing('travelType')
                                ? 'border-red-300 focus:border-red-400 focus:ring-red-400'
                                : 'border-slate-300 focus:border-slate-500 focus:ring-slate-500'
                            }`}
                          >
                            {TRAVEL_TYPES.map((travelType) => (
                              <option key={travelType} value={travelType}>
                                {travelType}
                              </option>
                            ))}
                          </select>
                          {isRequiredMissing('travelType') && (
                            <p className="mt-1 text-xs text-red-600">Required</p>
                          )}
                        </div>
                        <div>
                          <label
                            className="block text-xs font-medium text-slate-600"
                            htmlFor={`traveler-${item.id}`}
                          >
                            Traveler name
                          </label>
                          <input
                            id={`traveler-${item.id}`}
                            type="text"
                            value={item.travelerName}
                            onChange={(e) =>
                              updateLineItem(item.id, {
                                travelerName: e.target.value,
                              })
                            }
                            className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-1 ${
                              isRequiredMissing('travelerName')
                                ? 'border-red-300 focus:border-red-400 focus:ring-red-400'
                                : 'border-slate-300 focus:border-slate-500 focus:ring-slate-500'
                            }`}
                          />
                          {isRequiredMissing('travelerName') && (
                            <p className="mt-1 text-xs text-red-600">Required</p>
                          )}
                        </div>
                        <div className="md:col-span-2">
                          <label
                            className="block text-xs font-medium text-slate-600"
                            htmlFor={`tripPurpose-${item.id}`}
                          >
                            Trip purpose (optional)
                          </label>
                          <input
                            id={`tripPurpose-${item.id}`}
                            type="text"
                            value={item.tripPurpose}
                            onChange={(e) =>
                              updateLineItem(item.id, {
                                tripPurpose: e.target.value,
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                          />
                        </div>
                        <div>
                          <label
                            className="block text-xs font-medium text-slate-600"
                            htmlFor={`origin-${item.id}`}
                          >
                            Origin
                          </label>
                          <input
                            id={`origin-${item.id}`}
                            type="text"
                            value={item.origin}
                            onChange={(e) =>
                              updateLineItem(item.id, {
                                origin: e.target.value,
                              })
                            }
                            className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-1 ${
                              isRequiredMissing('origin')
                                ? 'border-red-300 focus:border-red-400 focus:ring-red-400'
                                : 'border-slate-300 focus:border-slate-500 focus:ring-slate-500'
                            }`}
                          />
                          {isRequiredMissing('origin') && (
                            <p className="mt-1 text-xs text-red-600">Required</p>
                          )}
                        </div>
                        <div>
                          <label
                            className="block text-xs font-medium text-slate-600"
                            htmlFor={`destination-${item.id}`}
                          >
                            Destination
                          </label>
                          <input
                            id={`destination-${item.id}`}
                            type="text"
                            value={item.destination}
                            onChange={(e) =>
                              updateLineItem(item.id, {
                                destination: e.target.value,
                              })
                            }
                            className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-1 ${
                              isRequiredMissing('destination')
                                ? 'border-red-300 focus:border-red-400 focus:ring-red-400'
                                : 'border-slate-300 focus:border-slate-500 focus:ring-slate-500'
                            }`}
                          />
                          {isRequiredMissing('destination') && (
                            <p className="mt-1 text-xs text-red-600">Required</p>
                          )}
                        </div>
                        <div>
                          <label
                            className="block text-xs font-medium text-slate-600"
                            htmlFor={`travelDate-${item.id}`}
                          >
                            Travel date
                          </label>
                          <input
                            id={`travelDate-${item.id}`}
                            type="date"
                            value={item.travelDate}
                            onChange={(e) =>
                              updateLineItem(item.id, {
                                travelDate: e.target.value,
                              })
                            }
                            className={`mt-1 w-full max-w-full appearance-none rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-1 ${
                              isRequiredMissing('travelDate')
                                ? 'border-red-300 focus:border-red-400 focus:ring-red-400'
                                : 'border-slate-300 focus:border-slate-500 focus:ring-slate-500'
                            }`}
                          />
                          {isRequiredMissing('travelDate') && (
                            <p className="mt-1 text-xs text-red-600">Required</p>
                          )}
                        </div>

                        {item.travelType === 'Flight' && (
                          <>
                            <div>
                              <label
                                className="block text-xs font-medium text-slate-600"
                                htmlFor={`travelClass-${item.id}`}
                              >
                                Travel class
                              </label>
                              <select
                                id={`travelClass-${item.id}`}
                                value={item.travelClass}
                                onChange={(e) =>
                                  updateLineItem(item.id, {
                                    travelClass: e.target.value,
                                  })
                                }
                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                              >
                                {FLIGHT_CLASSES.map((travelClass) => (
                                  <option key={travelClass} value={travelClass}>
                                    {travelClass}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label
                                className="block text-xs font-medium text-slate-600"
                                htmlFor={`distance-${item.id}`}
                              >
                                Distance (miles)
                              </label>
                              <input
                                id={`distance-${item.id}`}
                                type="number"
                                min={0}
                                step="0.01"
                                value={item.distanceMiles}
                                onChange={(e) =>
                                  updateLineItem(item.id, {
                                    distanceMiles: e.target.value,
                                  })
                                }
                                className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-1 ${
                                  isRequiredMissing('distanceMiles')
                                    ? 'border-red-300 focus:border-red-400 focus:ring-red-400'
                                    : 'border-slate-300 focus:border-slate-500 focus:ring-slate-500'
                                }`}
                              />
                              {isRequiredMissing('distanceMiles') && (
                                <p className="mt-1 text-xs text-red-600">Required</p>
                              )}
                            </div>
                          </>
                        )}

                        {(item.travelType === 'Car/Taxi' || item.travelType === 'Rail') && (
                          <>
                            {item.travelType === 'Car/Taxi' && (
                              <div>
                                <label
                                  className="block text-xs font-medium text-slate-600"
                                  htmlFor={`vehicleType-${item.id}`}
                                >
                                  Vehicle type
                                </label>
                                <select
                                  id={`vehicleType-${item.id}`}
                                  value={item.vehicleType || CAR_VEHICLE_TYPES[0]}
                                  onChange={(e) =>
                                    updateLineItem(item.id, {
                                      vehicleType: e.target.value,
                                    })
                                  }
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                                >
                                  {CAR_VEHICLE_TYPES.map((vehicleType) => (
                                    <option key={vehicleType} value={vehicleType}>
                                      {vehicleType}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                            <div>
                              <label
                                className="block text-xs font-medium text-slate-600"
                                htmlFor={`distance-${item.id}`}
                              >
                                Distance (miles)
                              </label>
                              <input
                                id={`distance-${item.id}`}
                                type="number"
                                min={0}
                                step="0.01"
                                value={item.distanceMiles}
                                onChange={(e) =>
                                  updateLineItem(item.id, {
                                    distanceMiles: e.target.value,
                                  })
                                }
                              className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-1 ${
                                isRequiredMissing('distanceMiles')
                                  ? 'border-red-300 focus:border-red-400 focus:ring-red-400'
                                  : 'border-slate-300 focus:border-slate-500 focus:ring-slate-500'
                              }`}
                              />
                            {isRequiredMissing('distanceMiles') && (
                              <p className="mt-1 text-xs text-red-600">Required</p>
                            )}
                            </div>
                          </>
                        )}

                        {item.travelType === 'Lodging' && (
                          <>
                            <div>
                              <label
                                className="block text-xs font-medium text-slate-600"
                                htmlFor={`nights-${item.id}`}
                              >
                                Number of nights
                              </label>
                              <input
                                id={`nights-${item.id}`}
                                type="number"
                                min={0}
                                step="1"
                                value={item.nights}
                                onChange={(e) =>
                                  updateLineItem(item.id, {
                                    nights: e.target.value,
                                  })
                                }
                                className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-1 ${
                                  isRequiredMissing('nights')
                                    ? 'border-red-300 focus:border-red-400 focus:ring-red-400'
                                    : 'border-slate-300 focus:border-slate-500 focus:ring-slate-500'
                                }`}
                              />
                              {isRequiredMissing('nights') && (
                                <p className="mt-1 text-xs text-red-600">Required</p>
                              )}
                            </div>
                            <div>
                              <label
                                className="block text-xs font-medium text-slate-600"
                                htmlFor={`spend-${item.id}`}
                              >
                                Spend amount (USD)
                              </label>
                              <input
                                id={`spend-${item.id}`}
                                type="number"
                                min={0}
                                step="0.01"
                                value={item.spendAmount}
                                onChange={(e) =>
                                  updateLineItem(item.id, {
                                    spendAmount: e.target.value,
                                  })
                                }
                                className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-1 ${
                                  isRequiredMissing('spendAmount')
                                    ? 'border-red-300 focus:border-red-400 focus:ring-red-400'
                                    : 'border-slate-300 focus:border-slate-500 focus:ring-slate-500'
                                }`}
                              />
                              {isRequiredMissing('spendAmount') && (
                                <p className="mt-1 text-xs text-red-600">Required</p>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="sm:col-span-1">
                          <label
                            className="block text-xs font-medium text-slate-600"
                            htmlFor={`itemName-${item.id}`}
                          >
                            Item name
                          </label>
                          <input
                            id={`itemName-${item.id}`}
                            type="text"
                            value={item.itemName}
                            onChange={(e) =>
                              updateLineItem(item.id, {
                                itemName: e.target.value,
                              })
                            }
                            className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-1 ${
                              isRequiredMissing('itemName')
                                ? 'border-red-300 focus:border-red-400 focus:ring-red-400'
                                : 'border-slate-300 focus:border-slate-500 focus:ring-slate-500'
                            }`}
                          />
                          {isRequiredMissing('itemName') && (
                            <p className="mt-1 text-xs text-red-600">Required</p>
                          )}
                        </div>
                        <div className="sm:col-span-1">
                          <label
                            className="block text-xs font-medium text-slate-600"
                            htmlFor={`category-${item.id}`}
                          >
                            Category
                          </label>
                          <select
                            id={`category-${item.id}`}
                            value={item.category}
                            onChange={(e) =>
                              updateLineItem(item.id, {
                                category: e.target.value,
                              })
                            }
                            className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-1 ${
                              isRequiredMissing('category')
                                ? 'border-red-300 focus:border-red-400 focus:ring-red-400'
                                : 'border-slate-300 focus:border-slate-500 focus:ring-slate-500'
                            }`}
                          >
                            {LINE_ITEM_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                          {isRequiredMissing('category') && (
                            <p className="mt-1 text-xs text-red-600">Required</p>
                          )}
                        </div>
                        <div className="sm:col-span-2">
                          <label
                            className="block text-xs font-medium text-slate-600"
                            htmlFor={`description-${item.id}`}
                          >
                            Description
                          </label>
                          <input
                            id={`description-${item.id}`}
                            type="text"
                            value={item.description}
                            onChange={(e) =>
                              updateLineItem(item.id, {
                                description: e.target.value,
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                          />
                        </div>
                        <div>
                          <label
                            className="block text-xs font-medium text-slate-600"
                            htmlFor={`quantity-${item.id}`}
                          >
                            Quantity
                          </label>
                          <input
                            id={`quantity-${item.id}`}
                            type="text"
                            inputMode="decimal"
                            value={item.quantity}
                            onChange={(e) =>
                              updateLineItem(item.id, {
                                quantity: e.target.value,
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                          />
                        </div>
                        <div>
                          <label
                            className="block text-xs font-medium text-slate-600"
                            htmlFor={`spend-${item.id}`}
                          >
                            Spend amount (USD)
                          </label>
                          <input
                            id={`spend-${item.id}`}
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder="0.00"
                            value={item.spendAmount}
                            onChange={(e) =>
                              updateLineItem(item.id, {
                                spendAmount: e.target.value,
                              })
                            }
                            className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-1 ${
                              isRequiredMissing('spendAmount')
                                ? 'border-red-300 focus:border-red-400 focus:ring-red-400'
                                : 'border-slate-300 focus:border-slate-500 focus:ring-slate-500'
                            }`}
                          />
                          {isRequiredMissing('spendAmount') && (
                            <p className="mt-1 text-xs text-red-600">Required</p>
                          )}
                        </div>
                        <div>
                          <label
                            className="block text-xs font-medium text-slate-600"
                            htmlFor={`vendor-${item.id}`}
                          >
                            Vendor
                          </label>
                          <input
                            id={`vendor-${item.id}`}
                            type="text"
                            value={item.vendor}
                            onChange={(e) =>
                              updateLineItem(item.id, {
                                vendor: e.target.value,
                              })
                            }
                            className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-1 ${
                              isRequiredMissing('vendor')
                                ? 'border-red-300 focus:border-red-400 focus:ring-red-400'
                                : 'border-slate-300 focus:border-slate-500 focus:ring-slate-500'
                            }`}
                          />
                          {isRequiredMissing('vendor') && (
                            <p className="mt-1 text-xs text-red-600">Required</p>
                          )}
                        </div>
                        <div>
                          <label
                            className="block text-xs font-medium text-slate-600"
                            htmlFor={`date-${item.id}`}
                          >
                            Purchase date
                          </label>
                          <input
                            id={`date-${item.id}`}
                            type="date"
                            value={item.purchaseDate}
                            onChange={(e) =>
                              updateLineItem(item.id, {
                                purchaseDate: e.target.value,
                              })
                            }
                            className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus:ring-1 ${
                              isRequiredMissing('purchaseDate')
                                ? 'border-red-300 focus:border-red-400 focus:ring-red-400'
                                : 'border-slate-300 focus:border-slate-500 focus:ring-slate-500'
                            }`}
                          />
                          {isRequiredMissing('purchaseDate') && (
                            <p className="mt-1 text-xs text-red-600">Required</p>
                          )}
                        </div>
                      </div>
                    )}
                    <div className="mt-4 flex justify-end">
                      <button
                        type="button"
                        onClick={() => removeLineItem(item.id)}
                        className="w-full text-right text-sm font-medium text-red-600 hover:text-red-700 hover:underline md:w-auto"
                      >
                        Remove Line Item
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={addLineItem}
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 shadow-sm transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-400 focus:ring-offset-2 md:w-auto"
              >
                {sessionMeta.calculatorType === 'business_travel'
                  ? 'Add Travel Entry'
                  : 'Add Line Item'}
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-medium text-slate-600">
                    Total emissions
                  </p>
                  <p className="mt-1 text-3xl font-semibold tabular-nums text-slate-900 md:text-4xl">
                    {formatMtCo2e(totalEmissionsMt)} mtCO2e
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSaveSession}
                  disabled={isSaving || !canSaveSession}
                  className="min-h-[44px] w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 md:w-auto md:min-w-[10rem]"
                >
                  {isSaving ? 'Saving...' : 'Save Session'}
                </button>
                {!canSaveSession && (
                  <p className="text-xs text-slate-500">
                    Complete all required fields to save.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {view === 'confirmation' && savedSession && (
          <div className="rounded-xl border border-emerald-200 bg-white p-6 shadow-sm sm:p-8">
            <p className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-base font-semibold text-emerald-700">
              <span aria-hidden="true">✅</span>
              <span>Session saved successfully.</span>
            </p>

            <h2 className="mt-6 text-xl font-semibold text-slate-900">
              {savedSession.calculatorTitle} Session Saved
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Session ID: {savedSession.id}
            </p>

            <dl className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  Client
                </dt>
                <dd className="mt-0.5 text-sm font-medium text-slate-900">
                  {savedSession.clientName || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  Reporting year
                </dt>
                <dd className="mt-0.5 text-sm font-medium text-slate-900">
                  {savedSession.reportingYear}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  Period
                </dt>
                <dd className="mt-0.5 text-sm font-medium text-slate-900">
                  {savedSession.reportingPeriod}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">
                  Preparer
                </dt>
                <dd className="mt-0.5 text-sm font-medium text-slate-900">
                  {savedSession.preparerName || '—'}
                </dd>
              </div>
            </dl>

            <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm font-medium text-slate-600">
                Total emissions
              </p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
                {formatMtCo2e(savedSession.totalEmissionsMtCo2e)} mtCO2e
              </p>
            </div>

            <button
              type="button"
              onClick={startNewSession}
              className="mt-6 min-h-[44px] w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2 md:w-auto"
            >
              Start New Session
            </button>
          </div>
        )}

        {showLeaveConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
            <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
              <p className="text-sm text-slate-700">
                You have unsaved changes. Are you sure you want to leave? Your
                data will be lost.
              </p>
              <div className="mt-5 flex flex-col gap-3 md:flex-row md:justify-end">
                <button
                  type="button"
                  onClick={handleStayOnPage}
                  className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 md:w-auto"
                >
                  Stay
                </button>
                <button
                  type="button"
                  onClick={handleConfirmLeave}
                  className="w-full rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-700 md:w-auto"
                >
                  Leave
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className={`mx-auto ${mainMaxWidth} px-6 py-4`}>
          <p className="text-xs text-slate-500">Powered by Green Cities Accord</p>
        </div>
      </footer>
    </div>
  )
}

export default App
