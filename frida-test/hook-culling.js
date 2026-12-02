// hook-culling.js — Culling Game: Sendai Colony v1.0.0, TES RUNTIME Frida #2.
// Target: dump chunk Lua SESUDAH dekripsi, terutama Mgrs/FightMgr.lua.
// Titik dump UTAMA: luaLS_loadbuffer di libslua.so (export, fallback +0x5b2c).
// Cadangan: luaL_loadbufferx (+0x2710), luaS_pcall (+0x42a0, penanda saja).
// Signature (SLua, bedah §2): luaLS_loadbuffer(L, buff, size, name)
//   args[0]=L, args[1]=buff, args[2]=size, args[3]=name (chunk name).
//   luaL_loadbufferx: (L, buff, sz, name, mode) — 4 arg pertama sama.
// Perilaku:
//   - tiap panggilan: send("hook fired: <fn> <nama> sz=<n> head=<16 byte hex>")
//   - dump FULL buffer (base64, satu pesan send object) HANYA kalau nama
//     mengandung "FightMgr" (28.670 byte -> ~38 KB base64, aman buat frida.log).
//   - marker wajib workflow: send("hook installed: luaLS_loadbuffer").
// SCOPE: battle/damage saja. TIDAK ada hook IAP/premium/currency.

const LIB = "libslua.so";
const OFF = { "luaLS_loadbuffer": 0x5b2c, "luaL_loadbufferx": 0x2710, "luaS_pcall": 0x42a0 };

function b64(bytes) {
    const tbl = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let out = "", i = 0;
    while (i + 2 < bytes.length) {
        const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
        out += tbl[(n >> 18) & 63] + tbl[(n >> 12) & 63] + tbl[(n >> 6) & 63] + tbl[n & 63];
        i += 3;
    }
    if (i + 1 < bytes.length) {
        const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
        out += tbl[(n >> 18) & 63] + tbl[(n >> 12) & 63] + tbl[(n >> 6) & 63] + "=";
    } else if (i < bytes.length) {
        const n = bytes[i] << 16;
        out += tbl[(n >> 18) & 63] + tbl[(n >> 12) & 63] + "==";
    }
    return out;
}

function hexHead(bytes, n) {
    let s = "";
    const m = Math.min(n || 16, bytes.length);
    for (let i = 0; i < m; i++) {
        const h = bytes[i].toString(16);
        s += (h.length === 1 ? "0" + h : h);
    }
    return s;
}

function hookLoadBuffer(exportName) {
    const mod = Process.findModuleByName(LIB);
    if (mod === null) { send("log: " + LIB + " belum termuat (skip " + exportName + ")"); return false; }
    let fn = null;
    try { fn = mod.findExportByName(exportName); } catch (e) { fn = null; }
    if (fn === null) {
        fn = mod.base.add(OFF[exportName]);
        send("log: " + exportName + " export tidak ketemu, pakai offset +0x" + OFF[exportName].toString(16));
    }
    try {
        Interceptor.attach(fn, {
            onEnter: function (args) {
                let sz = 0;
                try { sz = args[2].toInt32(); } catch (e) { return; }
                if (sz <= 0 || sz > 64 * 1024 * 1024) return;
                let name = "?";
                try { name = args[3].readCString() || "?"; } catch (e) {}
                let head = "";
                try {
                    const raw = args[1].readByteArray(Math.min(sz, 16));
                    if (raw) head = hexHead(new Uint8Array(raw), 16);
                } catch (e) {}
                send("hook fired: " + exportName + " " + name + " sz=" + sz + " head=" + head);
                // Dump FULL hanya untuk FightMgr.
                if (name.toLowerCase().indexOf("fightmgr") !== -1) {
                    try {
                        const raw = args[1].readByteArray(sz);
                        if (raw) {
                            send({ type: "fightmgr-dump", name: name, len: sz, b64: b64(new Uint8Array(raw)) });
                        }
                    } catch (e) {
                        send("log: dump FightMgr gagal: " + e);
                    }
                }
            }
        });
    } catch (e) {
        send("log: GAGAL hook " + exportName + ": " + e);
        return false;
    }
    send("hook installed: " + exportName);
    return true;
}

function hookAll() {
    const mod0 = Process.findModuleByName(LIB);
    if (mod0 === null) { send("log: " + LIB + " belum termuat"); return false; }
    send("log: " + LIB + " base=" + mod0.base);
    hookLoadBuffer("luaLS_loadbuffer");   // TITIK DUMP UTAMA
    hookLoadBuffer("luaL_loadbufferx");   // cadangan
    // luaS_pcall: penanda eksekusi saja, log tiap 500x.
    try {
        const mod = Process.findModuleByName(LIB);
        let pcall = null;
        try { pcall = mod.findExportByName("luaS_pcall"); } catch (e) { pcall = null; }
        if (pcall === null) pcall = mod.base.add(OFF["luaS_pcall"]);
        let n = 0;
        Interceptor.attach(pcall, {
            onEnter: function (args) {
                n++;
                if (n % 500 === 0) send("log: [luaS_pcall] " + n + "x dipanggil");
            }
        });
        send("hook installed: luaS_pcall");
    } catch (e) {
        send("log: GAGAL hook luaS_pcall: " + e);
    }
    return true;
}

// libslua.so dimuat belakangan — tunggu sampai ada.
let tries = 0;
const timer = setInterval(function () {
    tries++;
    if (Process.findModuleByName(LIB) !== null) {
        clearInterval(timer);
        hookAll();
    } else if (tries > 600) {
        clearInterval(timer);
        send("log: TIMEOUT: " + LIB + " tidak termuat setelah 600 detik");
    }
}, 1000);
send("log: hook-culling.js aktif — menunggu " + LIB);
