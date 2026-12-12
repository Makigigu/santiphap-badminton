'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useEffect, useMemo } from 'react';
import { format } from 'date-fns';
import { th } from 'date-fns/locale';

// --- Types ---
type BookingItem = {
  id: string;
  customerName: string;
  phoneNumber: string;
  date: string;
  startTime: string;
  price: number;
  status: string;
  slipUrl: string | null;
  createdAt: string;
  court: { name: string; type: string };
};

type GroupedHistory = {
    ids: string[];
    date: string;
    status: string;
    totalPrice: number;
    timeSlots: string[];
    courtName: string; // เก็บชื่อสนามเดียว (เพราะเราแยกกลุ่มตามสนามแล้ว)
    courtType: string;
    customerName: string;
    phoneNumber: string;
    createdAt: string;
    slipUrl: string | null;
};

export default function HistoryPage() {
  const router = useRouter(); 
  const [filter, setFilter] = useState<string>('all');
  const [allBookings, setAllBookings] = useState<BookingItem[]>([]);
  const [loading, setLoading] = useState(false);
  
  const [searchPhone, setSearchPhone] = useState('');
  const [hasSearched, setHasSearched] = useState(false);

  // ฟังก์ชันค้นหาประวัติ
  const fetchHistory = async (phoneToSearch: string) => {
    const clean = phoneToSearch.trim();
    if (!clean) return;

    setLoading(true);
    try {
      const res = await fetch(`/api/bookings/history?phone=${encodeURIComponent(clean)}`);
      if (res.ok) {
        const data = await res.json();
        setAllBookings(data);
        setHasSearched(true);
        localStorage.setItem('last_search_phone', clean);
      }
    } catch (error) {
      console.error("Error fetching history:", error);
    } finally {
      setLoading(false);
    }
  };

  // โหลดเบอร์โทรล่าสุดที่เคยค้นหาไว้อัตโนมัติ (เปิดหน้ามาเห็นเลย ไม่ต้องพิมพ์ใหม่)
  useEffect(() => {
    const savedPhone = localStorage.getItem('last_search_phone');
    if (savedPhone) {
      setSearchPhone(savedPhone);
      fetchHistory(savedPhone);
    }
  }, []);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    fetchHistory(searchPhone);
  };

  // --- Logic Grouping (แบบใหม่: แยกสนาม) ---
  const groupedBookings = useMemo(() => {
    // กรองตาม Tab
    const tabFiltered = allBookings.filter(item => {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const bookingDate = new Date(item.date);
        bookingDate.setHours(0, 0, 0, 0);
        const isPastDate = bookingDate.getTime() < today.getTime();
        const status = item.status.toUpperCase();

        if (filter === 'all') return true;
        if (filter === 'active') return ['PENDING', 'PAY_AT_COURT', 'PAID_VERIFY', 'APPROVED'].includes(status) && !isPastDate;
        if (filter === 'history') {
             const isEnded = ['COMPLETED', 'REJECTED', 'CANCELLED'].includes(status);
             return isEnded || isPastDate;
        }
        return true;
    });

    // จัดกลุ่ม (Group By Date + Status + Court)
    const groups: { [key: string]: GroupedHistory } = {};

    tabFiltered.forEach(b => {
        const dateStr = format(new Date(b.date), 'yyyy-MM-dd');
        
        // Key ใหม่: แยกตาม "วันที่" + "สถานะ" + "สนาม"
        // ผลลัพธ์: จองคนละสนาม จะแยกคนละการ์ด / จองสนามเดิมหลายชั่วโมง จะรวมการ์ดเดียว
        const key = `${dateStr}-${b.status}-${b.court.name}`;

        if (!groups[key]) {
            groups[key] = {
                ids: [b.id],
                date: b.date,
                status: b.status,
                totalPrice: b.price,
                timeSlots: [b.startTime],
                courtName: b.court.name,
                courtType: b.court.type,
                customerName: b.customerName,
                phoneNumber: b.phoneNumber,
                createdAt: b.createdAt,
                slipUrl: b.slipUrl
            };
        } else {
            groups[key].ids.push(b.id);
            groups[key].totalPrice += b.price;
            groups[key].timeSlots.push(b.startTime);
            if (b.slipUrl) groups[key].slipUrl = b.slipUrl;
        }
    });

    // เรียงลำดับตาม "เวลาที่กดจองเข้ามา" (ใหม่สุดขึ้นก่อน)
    return Object.values(groups).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  }, [allBookings, filter]);

  // Helper Functions
  const getStatusBadge = (status: string) => {
    switch (status.toUpperCase()) {
      case 'PENDING': return <span className="bg-red-100 text-red-600 px-3 py-1 rounded-full text-xs font-bold border border-red-200 flex items-center gap-1">💰 รอชำระเงิน</span>;
      case 'PAY_AT_COURT': return <span className="bg-purple-100 text-purple-700 px-3 py-1 rounded-full text-xs font-bold border border-purple-200 flex items-center gap-1">ล็อกคอร์ท (จ่ายหน้าสนาม)</span>;
      case 'PAID_VERIFY': return <span className="bg-yellow-100 text-yellow-700 px-3 py-1 rounded-full text-xs font-bold border border-yellow-200 flex items-center gap-1">⏳ รอตรวจสอบสลิป</span>;
      case 'APPROVED': return <span className="bg-green-100 text-green-700 px-3 py-1 rounded-full text-xs font-bold border border-green-200 flex items-center gap-1">✅ จองสำเร็จ</span>;
      case 'REJECTED': return <span className="bg-slate-100 text-slate-500 px-3 py-1 rounded-full text-xs font-bold border border-slate-200 flex items-center gap-1">❌ ปฏิเสธ</span>;
      case 'CANCELLED': return <span className="bg-slate-100 text-slate-500 px-3 py-1 rounded-full text-xs font-bold border border-slate-200 flex items-center gap-1">❌ ยกเลิกแล้ว</span>;
      default: return <span className="bg-slate-100 text-slate-500 px-3 py-1 rounded-full text-xs font-bold border border-slate-200">{status}</span>;
    }
  };

  const getStatusColorClass = (status: string) => {
      switch (status.toUpperCase()) {
          case 'APPROVED': return 'bg-green-500';
          case 'PAID_VERIFY': return 'bg-yellow-400';
          case 'PAY_AT_COURT': return 'bg-purple-500';
          case 'PENDING': return 'bg-red-500';
          default: return 'bg-slate-300';
      }
  };

  const formatCourtName = (name: string) => name.replace('COURT', 'สนาม');

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 pb-20">
      
      {/* Navbar */}
      <nav className="fixed top-0 w-full bg-white/90 backdrop-blur-md shadow-sm z-50 border-b border-slate-100">
        <div className="max-w-2xl mx-auto px-4 py-4 flex justify-between items-center">
          <Link href="/" className="flex items-center gap-2 cursor-pointer group">
            <div className="w-8 h-8 bg-slate-100 rounded-full flex items-center justify-center group-hover:bg-slate-200 transition text-slate-600">
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
            </div>
            <span className="font-bold text-slate-700 text-sm">กลับหน้าหลัก</span>
          </Link>
          <h1 className="text-lg font-extrabold text-slate-800">ประวัติการจอง</h1>
          <div className="w-20"></div> 
        </div>
      </nav>

      <main className="max-w-2xl mx-auto px-4 py-8 mt-16">
        
        {/* Search Box */}
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 mb-8 text-center">
            <h2 className="text-lg font-bold text-slate-800 mb-2">ค้นหาประวัติการจองของคุณ</h2>
            <p className="text-sm text-slate-500 mb-4">กรอกเบอร์โทรศัพท์ที่ใช้จอง เพื่อดูรายการย้อนหลัง</p>
            <form onSubmit={handleSearch} className="flex gap-2">
                <input 
                    type="tel" 
                    placeholder="เบอร์โทรศัพท์ (เช่น 081xxxxxxx)" 
                    value={searchPhone}
                    onChange={(e) => setSearchPhone(e.target.value)}
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-blue-500 transition"
                    required
                />
                <button 
                    type="submit" 
                    disabled={loading}
                    className="bg-blue-600 text-white px-6 py-3 rounded-xl font-bold hover:bg-blue-700 shadow-lg shadow-blue-200 transition disabled:bg-slate-300"
                >
                    {loading ? '...' : 'ค้นหา'}
                </button>
            </form>
        </div>

        {/* Loading Skeleton */}
        {loading && (
            <div className="space-y-4 mb-6 animate-pulse">
                {[1, 2].map((i) => (
                    <div key={i} className="bg-white p-5 rounded-2xl shadow-sm border border-slate-100">
                        <div className="flex justify-between items-center mb-3">
                            <div className="h-4 w-28 bg-slate-200 rounded"></div>
                            <div className="h-6 w-24 bg-slate-200 rounded-full"></div>
                        </div>
                        <div className="h-24 bg-slate-100 rounded-xl mb-3"></div>
                        <div className="h-4 w-36 bg-slate-200 rounded"></div>
                    </div>
                ))}
            </div>
        )}

        {/* Results */}
        {!loading && hasSearched && (
            <div className="animate-fade-in-up">
                {/* Tabs */}
                <div className="flex p-1 bg-white rounded-xl shadow-sm border border-slate-200 mb-6 sticky top-20 z-40">
                    {['all', 'active', 'history'].map((tab) => (
                        <button 
                            key={tab}
                            onClick={() => setFilter(tab)}
                            className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all capitalize ${filter === tab ? 'bg-blue-600 text-white shadow-md' : 'text-slate-500 hover:bg-slate-50'}`}
                        >
                            {tab === 'all' && 'ทั้งหมด'}
                            {tab === 'active' && 'กำลังดำเนินการ'}
                            {tab === 'history' && 'ประวัติเก่า'}
                        </button>
                    ))}
                </div>

                {/* List */}
                <div className="space-y-4">
                    {groupedBookings.length > 0 ? groupedBookings.map((group, index) => (
                        <div key={`${group.date}-${group.courtName}-${index}`} className="bg-white p-5 rounded-2xl shadow-sm border border-slate-100 hover:shadow-md transition-all relative overflow-hidden group">
                            
                            <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${getStatusColorClass(group.status)}`}></div>

                            {/* Header: วันที่ + สถานะ */}
                            <div className="flex justify-between items-start mb-3 pl-3">
                                <div>
                                    <p className="text-[10px] text-slate-400 font-mono mb-1">
                                        REF: {group.ids[0].split('-').pop()} {group.ids.length > 1 ? `(+${group.ids.length - 1})` : ''}
                                    </p>
                                    <h3 className="text-lg font-extrabold text-slate-800">
                                        {format(new Date(group.date), "d MMMM yyyy", { locale: th })}
                                    </h3>
                                </div>
                                {getStatusBadge(group.status)}
                            </div>

                            {/* Detail: แยกสนามชัดเจน */}
                            <div className="bg-slate-50 rounded-xl p-4 mb-3 border border-slate-100 ml-3">
                                <div className="flex items-center gap-3 mb-2">
                                    <span className="w-6 h-6 bg-white rounded-full flex items-center justify-center text-xs border border-slate-200 shadow-sm">🏟️</span>
                                    <span className="text-slate-700 font-bold text-sm">
                                        {formatCourtName(group.courtName)} <span className="font-normal text-slate-500">({group.courtType})</span>
                                    </span>
                                </div>
                                <div className="flex items-start gap-3 mb-2">
                                    <span className="w-6 h-6 bg-white rounded-full flex items-center justify-center text-xs border border-slate-200 shadow-sm mt-0.5">🕒</span>
                                    <div className="flex flex-wrap gap-1">
                                        {group.timeSlots.sort().map((t, i) => (
                                            <span key={i} className="bg-white border border-slate-200 px-2 py-0.5 rounded text-xs font-bold text-blue-600 whitespace-nowrap">
                                                {t} น.
                                            </span>
                                        ))}
                                    </div>
                                </div>
                                <div className="flex items-center gap-3">
                                    <span className="w-6 h-6 bg-white rounded-full flex items-center justify-center text-xs border border-slate-200 shadow-sm">💰</span>
                                    <span className="text-slate-700 font-bold text-sm">ยอดรวม {group.totalPrice.toLocaleString()} บาท</span>
                                </div>
                            </div>

                            {/* Actions */}
                            <div className="flex justify-between items-center pl-3 pt-2 border-t border-slate-100">
                                <p className="text-[10px] text-slate-400">ทำรายการ: {format(new Date(group.createdAt), "d MMM yy HH:mm", { locale: th })}</p>
                                
                                {group.status === 'PAID_VERIFY' && (
                                    <span className="text-xs text-yellow-600 font-bold flex items-center gap-1">
                                        <span className="w-2 h-2 bg-yellow-500 rounded-full animate-pulse"></span>
                                        รอแอดมินตรวจสอบ
                                    </span>
                                )}
                                
                                {group.status === 'PENDING' && (
                                     <Link href={`/payment?price=${group.totalPrice}&count=${group.ids.length}`} onClick={() => {
                                         // ส่งข้อมูลไปหน้าชำระเงิน
                                         const temp = {
                                             bookingIds: group.ids, 
                                             customerName: group.customerName,
                                             phoneNumber: group.phoneNumber,
                                             courtName: group.courtName, // ส่งชื่อสนามไป
                                             time: group.timeSlots.sort().join(', ') // ส่งเวลาทั้งหมดไป
                                         };
                                         localStorage.removeItem('paymentExpireTime');
                                         localStorage.removeItem('paymentExpireBookingKey');
                                         localStorage.setItem('tempBooking', JSON.stringify(temp));
                                     }} className="text-xs bg-blue-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-blue-700 transition shadow-sm animate-bounce flex items-center gap-1">
                                        👉 ชำระเงิน ({group.totalPrice}.-)
                                     </Link>
                                )}
                            </div>

                        </div>
                    )) : (
                        <div className="text-center py-16 text-slate-400 bg-slate-100/50 rounded-3xl border-2 border-dashed border-slate-200">
                            <p className="text-4xl mb-2">📭</p>
                            <p className="text-sm font-medium">ไม่พบประวัติการจองในหมวดนี้</p>
                        </div>
                    )}
                </div>
            </div>
        )}

      </main>
    </div>
  );
}