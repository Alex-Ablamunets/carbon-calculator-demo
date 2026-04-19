import { useMemo, useState } from 'react'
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
  'Travel & Events',
  'Other',
]

/** Placeholder factor: mtCO2e per USD spent */
const PLACEHOLDER_EMISSION_FACTOR = 0.001

function createEmptyLineItem() {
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

function parseSpendUsd(value) {
  const n = Number.parseFloat(String(value).replace(/,/g, ''))
  return Number.isFinite(n) && n >= 0 ? n : 0
}

function lineItemEmissionsMt(item) {
  return parseSpendUsd(item.spendAmount) * PLACEHOLDER_EMISSION_FACTOR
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
  const [sessionMeta, setSessionMeta] = useState(null)
  const [savedSession, setSavedSession] = useState(null)
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const totalEmissionsMt = useMemo(
    () => lineItems.reduce((sum, item) => sum + lineItemEmissionsMt(item), 0),
    [lineItems],
  )

  function openCategory(category) {
    setSelectedCategory(category)
    setView('form')
  }

  function backToHome() {
    setView('home')
    setSelectedCategory(null)
  }

  function backFromLineItemsToForm() {
    setView('form')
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

    if (selectedCategory.id === 'purchased_goods') {
      setSessionMeta(metadata)
      setLineItems([])
      setSaveError('')
      setView('lineItems')
    }
  }

  function addLineItem() {
    setLineItems((rows) => [...rows, createEmptyLineItem()])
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
        category: 'Purchased Goods & Services',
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
        const itemPayload = lineItems.map((row) => ({
          session_id: sessionRow.id,
          item_name: row.itemName,
          category: row.category,
          description: row.description,
          quantity: row.quantity ? Number.parseFloat(row.quantity) : null,
          spend_amount_usd: parseSpendUsd(row.spendAmount),
          vendor: row.vendor,
          purchase_date: row.purchaseDate || null,
          emissions_mtco2e: lineItemEmissionsMt(row),
        }))

        const { error: itemsError } = await supabase
          .from('purchased_goods_items')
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
    <div className="min-h-screen bg-slate-50 text-slate-900 antialiased">
      <header className="border-b border-slate-200 bg-white">
        <div className={`mx-auto ${mainMaxWidth} px-6 py-10`}>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            B&D Carbon Calculator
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
            <div className="grid gap-4 sm:grid-cols-2">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => openCategory(cat)}
                  className="group flex flex-col rounded-xl border border-slate-200 bg-white p-6 text-left shadow-sm transition hover:border-slate-300 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-slate-400 focus:ring-offset-2"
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
          </>
        )}

        {view === 'form' && selectedCategory && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <button
              type="button"
              onClick={backToHome}
              className="mb-6 text-sm font-medium text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline"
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

              <div className="grid gap-5 sm:grid-cols-2">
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
                  className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2 sm:w-auto sm:min-w-[10rem]"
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
                className="self-start text-sm font-medium text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline"
              >
                ← Edit session details
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-6 shadow-sm">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                Session summary
              </h2>
              <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
                Line items
              </h3>
              <button
                type="button"
                onClick={addLineItem}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 shadow-sm transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-400 focus:ring-offset-2"
              >
                Add Line Item
              </button>
            </div>

            {saveError && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {saveError}
              </p>
            )}

            {lineItems.length === 0 && (
              <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-600">
                No line items yet. Click &quot;Add Line Item&quot; to begin.
              </p>
            )}

            <ul className="space-y-4">
              {lineItems.map((item, index) => {
                const rowEmissions = lineItemEmissionsMt(item)
                return (
                  <li
                    key={item.id}
                    className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
                  >
                    <div className="mb-4 flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-sm font-medium text-slate-700">
                        Item {index + 1}
                      </span>
                      <div className="flex flex-wrap items-center gap-3 sm:justify-end">
                        <span className="text-sm text-slate-600">
                          Emissions:{' '}
                          <span className="font-semibold tabular-nums text-slate-900">
                            {formatMtCo2e(rowEmissions)} mtCO2e
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => removeLineItem(item.id)}
                          className="text-sm font-medium text-red-600 hover:text-red-700 hover:underline"
                        >
                          Delete
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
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
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                        />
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
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                        >
                          {LINE_ITEM_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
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
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                        />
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
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                        />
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
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                        />
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>

            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-medium text-slate-600">
                    Total emissions (placeholder factor)
                  </p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
                    {formatMtCo2e(totalEmissionsMt)} mtCO2e
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSaveSession}
                  disabled={isSaving}
                  className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2 sm:w-auto sm:min-w-[10rem]"
                >
                  {isSaving ? 'Saving...' : 'Save Session'}
                </button>
              </div>
            </div>
          </div>
        )}

        {view === 'confirmation' && savedSession && (
          <div className="rounded-xl border border-emerald-200 bg-white p-6 shadow-sm sm:p-8">
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
              Session saved successfully.
            </p>

            <h2 className="mt-6 text-xl font-semibold text-slate-900">
              Purchased Goods &amp; Services Session Saved
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Session ID: {savedSession.id}
            </p>

            <dl className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
              className="mt-6 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2"
            >
              Start New Session
            </button>
          </div>
        )}
      </main>
    </div>
  )
}

export default App
