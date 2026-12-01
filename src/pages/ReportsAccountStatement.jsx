import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { PERIOD_LABELS, todayKey, getFilterRange, formatFilterHint, formatMoney, formatDateKey } from './reportsShared';

const REF_LABELS = {
  opening: 'رصيد سابق',
  order: 'فاتورة طلب',
  credit: 'آجل',
  transfer: 'حوالة',
  invoice_posting: 'فاتورة',
  company_commission: 'عمولة الشركة',
  rent: 'إيجار',
  receipt: 'سند قبض',
  disbursement: 'سند صرف',
  transfer_in: 'تحويل وارد',
  transfer_out: 'تحويل صادر',
};

function getDisplayDebit(row) {
  if (row.is_opening) return row.balance < 0 ? Math.abs(row.balance) : 0;
  return Number(row.debit || 0);
}

function getDisplayCredit(row) {
  if (row.is_opening) return row.balance >= 0 ? Math.abs(row.balance) : 0;
  return Number(row.credit || 0);
}

function balanceClass(balance) {
  return balance >= 0
    ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'
    : 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300';
}

export default function ReportsAccountStatement() {
  const [entityType, setEntityType] = useState('captain');
  const [captains, setCaptains] = useState([]);
  const [stores, setStores] = useState([]);
  const [period, setPeriod] = useState('day');
  const [date, setDate] = useState(todayKey());
  const [fromDate, setFromDate] = useState(todayKey());
  const [toDate, setToDate] = useState(todayKey());
  const [captainId, setCaptainId] = useState('');
  const [storeId, setStoreId] = useState('');
  const [customer, setCustomer] = useState(null);
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerResults, setCustomerResults] = useState([]);
  const [customerSearching, setCustomerSearching] = useState(false);
  const [showCustomerList, setShowCustomerList] = useState(false);
  const [mode, setMode] = useState('detailed');
  const [includeOpening, setIncludeOpening] = useState(true);
  const [search, setSearch] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [voucherModal, setVoucherModal] = useState('');
  const [voucherForm, setVoucherForm] = useState({ amount: '', note: '', voucher_date: todayKey() });
  const [voucherMsg, setVoucherMsg] = useState('');
  const [voucherSaving, setVoucherSaving] = useState(false);
  const requestIdRef = useRef(0);
  const customerSearchRef = useRef(0);

  const range = getFilterRange(period, date, fromDate, toDate);
  const isStore = entityType === 'store';
  const isCustomer = entityType === 'customer';
  const selectedId = isCustomer
    ? (customer?.id || customer?.name || '')
    : (isStore ? storeId : captainId);

  useEffect(() => {
    api.getCaptains().then(setCaptains);
    api.getFinanceStores().then(setStores);
  }, []);

  useEffect(() => {
    setCaptainId('');
    setStoreId('');
    setCustomer(null);
    setCustomerQuery('');
    setCustomerResults([]);
    setShowCustomerList(false);
    setReport(null);
    setError('');
    setSearch('');
    setVoucherModal('');
    setVoucherMsg('');
    if (entityType === 'customer') {
      const today = todayKey();
      const from = new Date();
      from.setFullYear(from.getFullYear() - 2);
      const pad = (n) => String(n).padStart(2, '0');
      setPeriod('range');
      setFromDate(`${from.getFullYear()}-${pad(from.getMonth() + 1)}-${pad(from.getDate())}`);
      setToDate(today);
    }
  }, [entityType]);

  useEffect(() => {
    if (!isCustomer) return undefined;
    const q = customerQuery.trim();
    const requestId = ++customerSearchRef.current;
    const timer = setTimeout(() => {
      setCustomerSearching(true);
      api.searchCreditCustomers(q)
        .then((rows) => {
          if (requestId !== customerSearchRef.current) return;
          setCustomerResults(rows);
        })
        .catch(() => {
          if (requestId !== customerSearchRef.current) return;
          setCustomerResults([]);
        })
        .finally(() => {
          if (requestId !== customerSearchRef.current) return;
          setCustomerSearching(false);
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [customerQuery, isCustomer]);

  const handlePeriodChange = (nextPeriod) => {
    if (nextPeriod === 'range' && period !== 'range') {
      const current = getFilterRange(period, date, fromDate, toDate);
      setFromDate(current.from);
      setToDate(current.to);
    } else if (nextPeriod !== 'range' && period === 'range') {
      setDate(fromDate || todayKey());
    }
    setPeriod(nextPeriod);
  };

  useEffect(() => {
    if (!selectedId) {
      setReport(null);
      setError('');
      setLoading(false);
      return undefined;
    }

    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError('');

    api.getAccountStatement({
      period,
      date,
      from: range.from,
      to: range.to,
      captain_id: isStore || isCustomer ? undefined : captainId,
      store_id: isStore ? storeId : undefined,
      customer_id: isCustomer ? customer?.id : undefined,
      customer_name: isCustomer ? customer?.name : undefined,
      customer_phone: isCustomer ? customer?.phone : undefined,
      mode,
      include_opening: includeOpening,
    })
      .then((data) => {
        if (requestId !== requestIdRef.current) return;
        setReport(data);
      })
      .catch((err) => {
        if (requestId !== requestIdRef.current) return;
        setReport(null);
        setError(err.message || 'تعذر تحميل كشف الحساب');
      })
      .finally(() => {
        if (requestId !== requestIdRef.current) return;
        setLoading(false);
      });

    return undefined;
  }, [period, date, fromDate, toDate, captainId, storeId, customer, mode, includeOpening, isStore, isCustomer, selectedId, range.from, range.to]);

  const selectCustomer = (row) => {
    setCustomer(row);
    setCustomerQuery(row.name);
    setShowCustomerList(false);
  };

  const handleSaveCustomerVoucher = async (e) => {
    e.preventDefault();
    if (!customer) return;
    setVoucherSaving(true);
    setVoucherMsg('');
    try {
      await api.createCustomerVoucher({
        customer_id: customer.id || '',
        customer_name: customer.name,
        customer_phone: customer.phone || '',
        voucher_type: voucherModal,
        amount: Number(voucherForm.amount),
        note: voucherForm.note,
        voucher_date: voucherForm.voucher_date || todayKey(),
      });
      setVoucherMsg(voucherModal === 'receipt' ? 'تم إضافة سند القبض' : 'تم إضافة سند الصرف');
      setVoucherModal('');
      setVoucherForm({ amount: '', note: '', voucher_date: todayKey() });
      const data = await api.getAccountStatement({
        period,
        date,
        from: range.from,
        to: range.to,
        customer_id: customer.id || '',
        customer_name: customer.name,
        customer_phone: customer.phone || '',
        mode,
        include_opening: includeOpening,
      });
      setReport(data);
    } catch (err) {
      setVoucherMsg(err.message || 'تعذر حفظ السند');
    } finally {
      setVoucherSaving(false);
    }
  };

  const rows = (report?.rows || []).filter((row) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      row.notes?.toLowerCase().includes(q)
      || row.reference_id?.toString().toLowerCase().includes(q)
      || row.account_name?.toLowerCase().includes(q)
      || (REF_LABELS[row.reference_type] || row.reference_type)?.toLowerCase().includes(q)
    );
  });

  const reportFrom = report?.from || range.from;
  const reportTo = report?.to || range.to;

  const entityLabel = isCustomer
    ? (report?.customer?.name || customer?.name || '—')
    : isStore
      ? (report?.store?.name || '—')
      : (report?.captain ? `${report.captain.name} (${report.captain.captain_number})` : '—');

  const pageTitle = isCustomer ? 'كشف حساب العميل' : isStore ? 'كشف حساب المحل' : 'كشف حساب الكابتن';
  const pageHint = isCustomer
    ? 'عملاء الآجل والحوالة: ابحث بالاسم، ثم أضف سند قبض أو صرف'
    : isStore
      ? 'حركة مبيعات المحل: فواتير الطلبات والفواتير اليدوية'
      : 'حركة مالية تفصيلية: طلبات، عمولات، سندات، ورصيد جاري';
  const emptyHint = isCustomer
    ? 'ابحث عن العميل بالاسم لعرض كشف الحساب'
    : isStore
      ? 'اختر محلاً لعرض كشف الحساب'
      : 'اختر كابتناً لعرض كشف الحساب';

  return (
    <>
      <div className="page-header flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 report-print-hidden">
        <div>
          <h2>{pageTitle}</h2>
          <p>{pageHint}</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => window.print()}>طباعة</button>
      </div>

      <div className="card mb-5 report-print-hidden space-y-4">
        <div className="flex bg-gray-100 dark:bg-gray-700 p-1 rounded-lg w-fit">
          <button
            type="button"
            className={`px-4 py-1.5 rounded-md text-sm font-semibold ${!isStore && !isCustomer ? 'bg-white dark:bg-gray-800 shadow' : ''}`}
            onClick={() => setEntityType('captain')}
          >
            كابتن
          </button>
          <button
            type="button"
            className={`px-4 py-1.5 rounded-md text-sm font-semibold ${isStore ? 'bg-white dark:bg-gray-800 shadow' : ''}`}
            onClick={() => setEntityType('store')}
          >
            محل
          </button>
          <button
            type="button"
            className={`px-4 py-1.5 rounded-md text-sm font-semibold ${isCustomer ? 'bg-white dark:bg-gray-800 shadow' : ''}`}
            onClick={() => setEntityType('customer')}
          >
            عميل
          </button>
        </div>

        <div className="finance-tabs-bar">
          <div className="finance-filter-periods">
            {Object.entries(PERIOD_LABELS).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`finance-filter-period-btn ${period === key ? 'active' : ''}`}
                onClick={() => handlePeriodChange(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="finance-page-filter flex-wrap">
            {isCustomer ? (
              <div className="relative min-w-[240px] flex-1 max-w-md">
                <input
                  type="search"
                  className="finance-filter-select w-full"
                  placeholder="ابحث باسم العميل أو رقم الجوال..."
                  value={customerQuery}
                  onChange={(e) => {
                    setCustomerQuery(e.target.value);
                    setCustomer(null);
                    setShowCustomerList(true);
                  }}
                  onFocus={() => setShowCustomerList(true)}
                />
                {showCustomerList && (
                  <div className="absolute z-20 mt-1 w-full max-h-64 overflow-auto rounded-lg border bg-white dark:bg-gray-800 dark:border-gray-600 shadow-lg">
                    {customerSearching && (
                      <p className="px-3 py-2 text-sm text-gray-500">جاري البحث...</p>
                    )}
                    {!customerSearching && customerResults.length === 0 && (
                      <p className="px-3 py-2 text-sm text-gray-500">لا يوجد عملاء آجل أو حوالة مطابقين</p>
                    )}
                    {customerResults.map((row) => (
                      <button
                        key={`${row.id || row.name}-${row.phone || ''}`}
                        type="button"
                        className="w-full text-right px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700"
                        onClick={() => selectCustomer(row)}
                      >
                        <span className="block font-semibold">{row.name}</span>
                        <span className="block text-xs text-gray-500">
                          {row.phone ? `${row.phone} — ` : ''}
                          {row.orders_count} طلب
                          {row.credit_count ? ` · آجل ${row.credit_count}` : ''}
                          {row.transfer_count ? ` · حوالة ${row.transfer_count}` : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : isStore ? (
              <select
                className="finance-filter-select"
                value={storeId}
                onChange={(e) => setStoreId(e.target.value)}
              >
                <option value="">اختر المحل...</option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            ) : (
              <select
                className="finance-filter-select"
                value={captainId}
                onChange={(e) => setCaptainId(e.target.value)}
              >
                <option value="">اختر الكابتن...</option>
                {captains.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.captain_number})</option>
                ))}
              </select>
            )}
            {period === 'range' ? (
              <>
                <input className="finance-filter-date-input" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
                <input className="finance-filter-date-input" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
              </>
            ) : (
              <input className="finance-filter-date-input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            )}
            <span className="finance-filter-hint">{formatFilterHint(period, range)}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex bg-gray-100 dark:bg-gray-700 p-1 rounded-lg">
            <button
              type="button"
              className={`px-3 py-1.5 rounded-md text-sm font-semibold ${mode === 'detailed' ? 'bg-white dark:bg-gray-800 shadow' : ''}`}
              onClick={() => setMode('detailed')}
            >
              {isCustomer ? 'تحليلي (طلبات)' : isStore ? 'تحليلي (فواتير)' : 'تحليلي (طلبات)'}
            </button>
            <button
              type="button"
              className={`px-3 py-1.5 rounded-md text-sm font-semibold ${mode === 'summary' ? 'bg-white dark:bg-gray-800 shadow' : ''}`}
              onClick={() => setMode('summary')}
            >
              تجميعي (يومي)
            </button>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
            <input type="checkbox" checked={includeOpening} onChange={(e) => setIncludeOpening(e.target.checked)} />
            مع الرصيد السابق
          </label>
          <input
            type="text"
            className="finance-filter-select max-w-xs"
            placeholder="بحث في البيان..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {isCustomer && customer && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setVoucherModal('receipt');
                  setVoucherForm({ amount: '', note: '', voucher_date: todayKey() });
                  setVoucherMsg('');
                }}
              >
                + سند قبض
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  setVoucherModal('disbursement');
                  setVoucherForm({ amount: '', note: '', voucher_date: todayKey() });
                  setVoucherMsg('');
                }}
              >
                + سند صرف
              </button>
            </div>
          )}
        </div>
        {voucherMsg && <p className="text-sm text-green-700 dark:text-green-400">{voucherMsg}</p>}
      </div>

      <div className="card report-page">
        <div className="report-print-header">
          <h3>{isCustomer ? 'كشف حساب العميل' : isStore ? 'كشف حساب المحل' : 'كشف حساب الكابتن التحليلي'}</h3>
          <p>{isCustomer ? 'العميل' : isStore ? 'المحل' : 'الكابتن'}: {entityLabel}{isCustomer && customer?.phone ? ` — ${customer.phone}` : ''}</p>
          <p>
            الفترة: {PERIOD_LABELS[period] || period}
            {' — '}
            من {formatDateKey(reportFrom)} إلى {formatDateKey(reportTo)}
          </p>
          <p>
            الرصيد السابق: {includeOpening ? 'مفعّل' : 'معطّل'}
          </p>
        </div>

        {!selectedId && (
          <p className="text-gray-500 dark:text-gray-400 py-8 text-center">
            {emptyHint}
          </p>
        )}

        {error && <p className="text-red-600 py-4 text-center">{error}</p>}
        {loading && selectedId && <p className="text-gray-500 py-8 text-center">جاري التحميل...</p>}

        {!loading && selectedId && report && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5 report-print-hidden">
              <div className="rounded-xl border dark:border-gray-700 p-3 bg-gray-50 dark:bg-gray-900/40">
                <p className="text-xs text-gray-500">رصيد افتتاحي</p>
                <p className="font-bold text-lg">{formatMoney(report.summary.opening_balance)}</p>
              </div>
              <div className="rounded-xl border dark:border-gray-700 p-3 bg-gray-50 dark:bg-gray-900/40">
                <p className="text-xs text-gray-500">رصيد ختامي</p>
                <p className="font-bold text-lg">{formatMoney(Math.abs(report.summary.closing_balance))}</p>
                <span className={`text-xs px-2 py-0.5 rounded ${balanceClass(report.summary.closing_balance)}`}>
                  {report.summary.closing_status}
                </span>
              </div>
              <div className="rounded-xl border dark:border-gray-700 p-3 bg-gray-50 dark:bg-gray-900/40">
                <p className="text-xs text-gray-500">إجمالي مدين</p>
                <p className="font-bold text-lg text-red-600">{formatMoney(report.summary.total_debit)}</p>
              </div>
              <div className="rounded-xl border dark:border-gray-700 p-3 bg-gray-50 dark:bg-gray-900/40">
                <p className="text-xs text-gray-500">إجمالي دائن</p>
                <p className="font-bold text-lg text-green-600">{formatMoney(report.summary.total_credit)}</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="data-table statement-table w-full text-sm">
                <thead>
                  <tr>
                    <th>التاريخ</th>
                    <th>المستند</th>
                    <th>المرجع</th>
                    <th>مدين</th>
                    <th>دائن</th>
                    <th>الرصيد</th>
                    <th>الحالة</th>
                    <th>{isStore ? 'الكابتن / البيان' : 'البيان'}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center text-gray-500 py-8">
                        لا توجد حركات في هذه الفترة — جرّب توسيع الفترة (شهر أو فترة)
                      </td>
                    </tr>
                  ) : rows.map((row, idx) => (
                    <tr key={`${row.reference_type}-${row.reference_id}-${idx}`} className={row.is_opening ? 'bg-blue-50/60 dark:bg-blue-900/20 font-semibold' : ''}>
                      <td>{row.is_opening ? '—' : formatDateKey(row.journal_date)}</td>
                      <td>{REF_LABELS[row.reference_type] || row.reference_type}</td>
                      <td>{row.is_opening ? '—' : (row.reference_id || '—')}</td>
                      <td className="text-red-600 font-semibold">{formatMoney(getDisplayDebit(row))}</td>
                      <td className="text-green-600 font-semibold">{formatMoney(getDisplayCredit(row))}</td>
                      <td className="font-bold">{formatMoney(Math.abs(row.balance))}</td>
                      <td>
                        <span className={`text-xs px-2 py-0.5 rounded ${balanceClass(row.balance)}`}>
                          {row.balance_status}
                        </span>
                      </td>
                      <td className="text-right max-w-md">
                        {isStore && !row.is_opening && row.account_name ? (
                          <>
                            <span className="font-semibold">{row.account_name}</span>
                            {row.notes ? ` — ${row.notes}` : ''}
                          </>
                        ) : (
                          row.notes || '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                {rows.length > 0 && (
                  <tfoot>
                    <tr className="font-bold bg-yellow-50 dark:bg-yellow-900/20">
                      <td colSpan={3}>الإجمالي</td>
                      <td className="text-red-700">{formatMoney(report.summary.total_debit)}</td>
                      <td className="text-green-700">{formatMoney(report.summary.total_credit)}</td>
                      <td>{formatMoney(Math.abs(report.summary.closing_balance))}</td>
                      <td>
                        <span className={`text-xs px-2 py-0.5 rounded ${balanceClass(report.summary.closing_balance)}`}>
                          {report.summary.closing_status}
                        </span>
                      </td>
                      <td>{report.summary.entries_count} حركة</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </>
        )}
      </div>

      {voucherModal && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4 report-print-hidden">
          <form
            className="card w-full max-w-md space-y-3"
            onSubmit={handleSaveCustomerVoucher}
          >
            <h3 className="text-lg font-bold">
              {voucherModal === 'receipt' ? 'سند قبض للعميل' : 'سند صرف للعميل'}
            </h3>
            <p className="text-sm text-gray-500">
              {customer?.name}{customer?.phone ? ` — ${customer.phone}` : ''}
            </p>
            <label className="block text-sm font-medium">
              المبلغ
              <input
                type="number"
                min="0"
                step="0.01"
                required
                className="finance-filter-select w-full mt-1"
                value={voucherForm.amount}
                onChange={(e) => setVoucherForm((prev) => ({ ...prev, amount: e.target.value }))}
              />
            </label>
            <label className="block text-sm font-medium">
              التاريخ
              <input
                type="date"
                className="finance-filter-date-input w-full mt-1"
                value={voucherForm.voucher_date}
                onChange={(e) => setVoucherForm((prev) => ({ ...prev, voucher_date: e.target.value }))}
              />
            </label>
            <label className="block text-sm font-medium">
              ملاحظة
              <input
                type="text"
                className="finance-filter-select w-full mt-1"
                value={voucherForm.note}
                onChange={(e) => setVoucherForm((prev) => ({ ...prev, note: e.target.value }))}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn btn-secondary" onClick={() => setVoucherModal('')}>
                إلغاء
              </button>
              <button type="submit" className="btn btn-primary" disabled={voucherSaving}>
                {voucherSaving ? 'جاري الحفظ...' : 'حفظ'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
