import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable,
  RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';

// GANTI dengan alamat dari cloudflared, diakhiri /api
const API = ' https://gentle-nuclear-offshore-pockets.trycloudflare.com/api';
// ===================================================================
// Warna (senada dengan dashboard admin)
// ===================================================================
const C = {
  bg: '#0e1014', surface: '#161920', surface2: '#1d212a', border: '#272c36',
  text: '#e8eaef', muted: '#97a0b0', primary: '#6366f1',
  ok: '#34d399', warn: '#fbbf24', danger: '#f87171', info: '#60a5fa',
};

const STATUS = {
  pending:   { label: 'Menunggu',   color: C.warn },
  paid:      { label: 'Dibayar',    color: C.info },
  shipped:   { label: 'Dikirim',    color: C.ok },
  cancelled: { label: 'Dibatalkan', color: C.danger },
};

// ===================================================================
// Komunikasi dengan API (sama seperti fungsi api() di dashboard)
// ===================================================================
async function request(path, token, options = {}) {
  let res;
  try {
    res = await fetch(API + path, {
      ...options,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
    });
  } catch (e) {
    throw new Error('Tidak bisa terhubung ke server. Cek alamat API dan pastikan tunnel menyala.');
  }
  if (res.status === 204) return null;
  let body = {};
  try { body = await res.json(); } catch (e) { /* bukan JSON */ }
  if (!res.ok) {
    const firstError = body.errors ? Object.values(body.errors)[0][0] : null;
    const error = new Error(firstError || body.message || 'Terjadi kesalahan (HTTP ' + res.status + ')');
    error.status = res.status;
    throw error;
  }
  return body;
}

// Format Rupiah tanpa Intl, supaya aman di semua HP
const rupiah = (n) => 'Rp' + String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const tanggal = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '-');
const inisial = (title) => title.split(' ').slice(0, 2).map((w) => w[0]).join('').toUpperCase();

// ===================================================================
// Aplikasi
// ===================================================================
export default function App() {
  const [session, setSession] = useState(null); // { token, user }

  return (
    <View style={s.root}>
      <StatusBar style="light" />
      {session
        ? <Main session={session} onLogout={() => setSession(null)} />
        : <Login onLogin={setSession} />}
    </View>
  );
}

// ---------------- Login ----------------
function Login({ onLogin }) {
  const [email, setEmail] = useState('budi@toko.test');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const body = await request('/login', null, {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      onLogin({ token: body.token, user: body.user });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={s.loginWrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.loginCard}>
        <View style={s.brandRow}>
          <View style={s.brandMark}><Text style={s.brandMarkText}>TB</Text></View>
          <Text style={s.brandText}>Toko Buku</Text>
        </View>
        <Text style={s.h1}>Masuk</Text>
        <Text style={s.muted}>Pesan buku favoritmu langsung dari HP.</Text>
        {error ? <Text style={s.errorBox}>{error}</Text> : null}
        <Text style={s.label}>Email</Text>
        <TextInput
          style={s.input} value={email} onChangeText={setEmail}
          autoCapitalize="none" keyboardType="email-address" placeholderTextColor={C.muted}
        />
        <Text style={s.label}>Password</Text>
        <TextInput
          style={s.input} value={password} onChangeText={setPassword}
          secureTextEntry placeholder="password" placeholderTextColor={C.muted}
        />
        <Button title="Masuk" onPress={submit} busy={busy} />
      </View>
    </KeyboardAvoidingView>
  );
}

// ---------------- Kerangka setelah login ----------------
function Main({ session, onLogout }) {
  const [tab, setTab] = useState('katalog');

  async function logout() {
    try { await request('/logout', session.token, { method: 'POST' }); } catch (e) { /* abaikan */ }
    onLogout();
  }

  function confirmLogout() {
    Alert.alert('Keluar?', 'Anda perlu masuk lagi untuk memesan.', [
      { text: 'Batal', style: 'cancel' },
      { text: 'Keluar', style: 'destructive', onPress: logout },
    ]);
  }

  return (
    <View style={s.flex}>
      <View style={s.header}>
        <View>
          <Text style={s.muted}>Halo,</Text>
          <Text style={s.h2}>{session.user.name}</Text>
        </View>
        <Pressable onPress={confirmLogout} style={s.headerBtn}>
          <Text style={s.headerBtnText}>Keluar</Text>
        </Pressable>
      </View>

      {tab === 'katalog'
        ? <Katalog token={session.token} onOrdered={() => setTab('pesanan')} />
        : <Pesanan token={session.token} />}

      <View style={s.tabBar}>
        <TabButton label="Katalog" active={tab === 'katalog'} onPress={() => setTab('katalog')} />
        <TabButton label="Pesanan Saya" active={tab === 'pesanan'} onPress={() => setTab('pesanan')} />
      </View>
    </View>
  );
}

// ---------------- Katalog buku ----------------
function Katalog({ token, onOrdered }) {
  const [books, setBooks] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState(null);
  const [selected, setSelected] = useState(null);

  const load = useCallback(async () => {
    try {
      const [b, c] = await Promise.all([request('/books', token), request('/categories', token)]);
      setBooks(b.data);
      setCategories(c.data);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [token]);

  useEffect(() => { load().finally(() => setLoading(false)); }, [load]);

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return books.filter((b) =>
      (!q || b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q)) &&
      (!category || b.category?.id === category));
  }, [books, search, category]);

  if (loading) return <Center><ActivityIndicator color={C.primary} size="large" /></Center>;

  return (
    <View style={s.flex}>
      <View style={s.searchBox}>
        <TextInput
          style={s.input} placeholder="Cari judul atau penulis..." placeholderTextColor={C.muted}
          value={search} onChangeText={setSearch}
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipsScroll} contentContainerStyle={s.chips}>
        <Chip label="Semua" active={!category} onPress={() => setCategory(null)} />
        {categories.map((c) => (
          <Chip key={c.id} label={c.name} active={category === c.id} onPress={() => setCategory(c.id)} />
        ))}
      </ScrollView>
      {error ? <Text style={[s.errorBox, s.mx]}>{error}</Text> : null}
      <FlatList
        data={shown}
        keyExtractor={(b) => String(b.id)}
        contentContainerStyle={s.listPad}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} colors={[C.primary]} tintColor={C.primary} />}
        ListEmptyComponent={<Text style={s.empty}>Tidak ada buku yang cocok.</Text>}
        renderItem={({ item }) => <BookCard book={item} onPress={() => setSelected(item)} />}
      />
      <OrderSheet
        book={selected}
        token={token}
        onClose={() => setSelected(null)}
        onDone={() => { setSelected(null); load(); onOrdered(); }}
      />
    </View>
  );
}

function BookCard({ book, onPress }) {
  const habis = book.stock <= 0;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, pressed && s.pressed]}>
      <View style={s.cover}><Text style={s.coverText}>{inisial(book.title)}</Text></View>
      <View style={s.flex}>
        <Text style={s.cardTitle} numberOfLines={2}>{book.title}</Text>
        <Text style={s.muted} numberOfLines={1}>{book.author}</Text>
        <View style={s.cardFoot}>
          <Text style={s.price}>{rupiah(book.price)}</Text>
          <Badge
            label={habis ? 'Habis' : 'Stok ' + book.stock}
            color={habis ? C.danger : book.stock <= 3 ? C.warn : C.muted}
          />
        </View>
      </View>
    </Pressable>
  );
}

// ---------------- Lembar pemesanan (muncul dari bawah) ----------------
function OrderSheet({ book, token, onClose, onDone }) {
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { setQty(1); setError(''); }, [book]);

  if (!book) return null;
  const max = Math.min(10, book.stock);

  async function order() {
    setBusy(true);
    setError('');
    try {
      await request('/orders', token, {
        method: 'POST',
        body: JSON.stringify({ book_id: book.id, quantity: qty }),
      });
      Alert.alert('Pesanan dibuat', qty + ' x ' + book.title + '\nTotal ' + rupiah(book.price * qty));
      onDone();
    } catch (e) {
      setError(e.message);   // contoh: 422 "Stok tidak cukup"
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={s.sheet}>
        <View style={s.handle} />
        <Text style={s.h2}>{book.title}</Text>
        <Text style={s.muted}>{book.author} · {book.category?.name ?? '-'}</Text>
        {book.description ? <Text style={s.desc}>{book.description}</Text> : null}

        <View style={s.rowBetween}>
          <Text style={s.label}>Harga</Text>
          <Text style={s.price}>{rupiah(book.price)}</Text>
        </View>
        <View style={s.rowBetween}>
          <Text style={s.label}>Jumlah</Text>
          <View style={s.stepper}>
            <StepButton label="−" disabled={qty <= 1} onPress={() => setQty(qty - 1)} />
            <Text style={s.qty}>{qty}</Text>
            <StepButton label="+" disabled={qty >= max} onPress={() => setQty(qty + 1)} />
          </View>
        </View>
        <View style={[s.rowBetween, s.totalRow]}>
          <Text style={s.label}>Total</Text>
          <Text style={s.total}>{rupiah(book.price * qty)}</Text>
        </View>

        {error ? <Text style={s.errorBox}>{error}</Text> : null}
        <Button title={max < 1 ? 'Stok habis' : 'Pesan sekarang'} onPress={order} busy={busy} disabled={max < 1} />
      </View>
    </Modal>
  );
}

// ---------------- Riwayat pesanan ----------------
function Pesanan({ token }) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const body = await request('/orders', token);
      setOrders(body.data);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [token]);

  // dimuat ulang tiap 15 detik, sehingga perubahan status dari admin langsung terlihat
  useEffect(() => {
    load().finally(() => setLoading(false));
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load]);

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  if (loading) return <Center><ActivityIndicator color={C.primary} size="large" /></Center>;

  return (
    <FlatList
      data={orders}
      keyExtractor={(o) => String(o.id)}
      contentContainerStyle={s.listPad}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} colors={[C.primary]} tintColor={C.primary} />}
      ListHeaderComponent={error ? <Text style={s.errorBox}>{error}</Text> : null}
      ListEmptyComponent={<Text style={s.empty}>Belum ada pesanan. Pilih buku di Katalog.</Text>}
      renderItem={({ item }) => {
        const st = STATUS[item.status] || { label: item.status, color: C.muted };
        return (
          <View style={s.card}>
            <View style={s.flex}>
              <View style={s.rowBetween}>
                <Text style={s.muted}>#{item.id} · {tanggal(item.created_at)}</Text>
                <Badge label={st.label} color={st.color} />
              </View>
              <Text style={s.cardTitle}>{item.book ? item.book.title : '-'}</Text>
              <View style={s.rowBetween}>
                <Text style={s.muted}>{item.quantity} buku</Text>
                <Text style={s.price}>{rupiah(item.total_price)}</Text>
              </View>
            </View>
          </View>
        );
      }}
    />
  );
}

// ===================================================================
// Komponen kecil
// ===================================================================
function Button({ title, onPress, busy, disabled }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || disabled}
      style={({ pressed }) => [s.btn, (pressed || busy || disabled) && s.pressed]}
    >
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.btnText}>{title}</Text>}
    </Pressable>
  );
}

function StepButton({ label, onPress, disabled }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[s.stepBtn, disabled && s.disabled]}>
      <Text style={s.stepText}>{label}</Text>
    </Pressable>
  );
}

function Chip({ label, active, onPress }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && s.chipActive]}>
      <Text style={[s.chipText, active && s.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

function Badge({ label, color }) {
  return (
    <View style={[s.badge, { backgroundColor: color + '24' }]}>
      <Text style={[s.badgeText, { color }]}>{label}</Text>
    </View>
  );
}

function TabButton({ label, active, onPress }) {
  return (
    <Pressable onPress={onPress} style={[s.tab, active && s.tabActive]}>
      <Text style={[s.tabText, active && s.tabTextActive]}>{label}</Text>
    </Pressable>
  );
}

function Center({ children }) {
  return <View style={s.center}>{children}</View>;
}

// ===================================================================
// Gaya tampilan
// ===================================================================
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  mx: { marginHorizontal: 16 },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.35 },

  h1: { color: C.text, fontSize: 26, fontWeight: '700' },
  h2: { color: C.text, fontSize: 20, fontWeight: '700' },
  muted: { color: C.muted, fontSize: 13 },
  label: { color: C.muted, fontSize: 13, fontWeight: '600' },
  desc: { color: C.text, fontSize: 14, lineHeight: 20 },
  empty: { color: C.muted, textAlign: 'center', marginTop: 48 },
  errorBox: {
    color: C.danger, backgroundColor: C.danger + '24', borderRadius: 10,
    padding: 10, fontSize: 14, overflow: 'hidden',
  },

  loginWrap: { flex: 1, justifyContent: 'center', padding: 20 },
  loginCard: {
    backgroundColor: C.surface, borderColor: C.border, borderWidth: 1,
    borderRadius: 18, padding: 22, gap: 10,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  brandMark: {
    width: 36, height: 36, borderRadius: 10, backgroundColor: C.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  brandMarkText: { color: '#fff', fontWeight: '800' },
  brandText: { color: C.text, fontWeight: '700', fontSize: 16 },

  input: {
    backgroundColor: C.surface2, borderColor: C.border, borderWidth: 1, borderRadius: 10,
    color: C.text, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15,
  },
  btn: {
    backgroundColor: C.primary, borderRadius: 12, paddingVertical: 14,
    alignItems: 'center', marginTop: 8,
  },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 16 },

  header: {
    paddingTop: 52, paddingHorizontal: 16, paddingBottom: 12,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  headerBtn: { borderColor: C.border, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  headerBtnText: { color: C.text, fontWeight: '600' },

  searchBox: { paddingHorizontal: 16 },
  chipsScroll: { flexGrow: 0 },
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  chip: {
    borderColor: C.border, borderWidth: 1, borderRadius: 999,
    paddingHorizontal: 14, paddingVertical: 7, backgroundColor: C.surface,
  },
  chipActive: { backgroundColor: C.primary, borderColor: C.primary },
  chipText: { color: C.muted, fontWeight: '600', fontSize: 13 },
  chipTextActive: { color: '#fff' },

  listPad: { padding: 16, paddingTop: 4, gap: 10 },
  card: {
    flexDirection: 'row', gap: 12, backgroundColor: C.surface, borderColor: C.border,
    borderWidth: 1, borderRadius: 16, padding: 12,
  },
  cover: {
    width: 56, height: 76, borderRadius: 10, backgroundColor: C.primary + '30',
    alignItems: 'center', justifyContent: 'center',
  },
  coverText: { color: C.primary, fontWeight: '800', fontSize: 18 },
  cardTitle: { color: C.text, fontWeight: '700', fontSize: 15, marginVertical: 2 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  price: { color: C.text, fontWeight: '700' },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { fontSize: 12, fontWeight: '700' },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: {
    backgroundColor: C.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22,
    padding: 20, paddingBottom: 32, gap: 12, borderColor: C.border, borderWidth: 1,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.border, marginBottom: 4 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  totalRow: { borderTopColor: C.border, borderTopWidth: 1, paddingTop: 12 },
  total: { color: C.text, fontWeight: '800', fontSize: 20 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stepBtn: {
    width: 36, height: 36, borderRadius: 10, backgroundColor: C.surface2,
    borderColor: C.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center',
  },
  stepText: { color: C.text, fontSize: 18, fontWeight: '700' },
  qty: { color: C.text, fontSize: 18, fontWeight: '700', minWidth: 20, textAlign: 'center' },

  tabBar: {
    flexDirection: 'row', gap: 8, padding: 10, paddingBottom: 24,
    backgroundColor: C.surface, borderTopColor: C.border, borderTopWidth: 1,
  },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 12 },
  tabActive: { backgroundColor: C.primary + '30' },
  tabText: { color: C.muted, fontWeight: '600' },
  tabTextActive: { color: C.text },
});
