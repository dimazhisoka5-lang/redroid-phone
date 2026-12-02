// hook-dragonball.js — DragonBall LimitBreak: hook XXTEA runtime di Redroid.
// VERSI REDROID (ringan): log kunci + sign + nama chunk + outLen + 16 byte
// pertama hasil dekripsi (hex) saja. TANPA dump penuh — frida.log tidak boleh
// meledak (48 MB .jsc di assets).
//
// TARGET (terverifikasi dari libcocos2dlua.so arm64, .dynsym GLOBAL):
//   xxtea_decrypt            0x6b4a6c  _Z13xxtea_decryptPhjS_jPj
//   LuaStack::luaLoadBuffer  0x5abe08
//   LuaStack::setXXTEAKeyAndSign 0x5aab10
//   ResourcesDecode::decodeData  0x970448
//   ResourcesDecode::setXXTeaKey  0x970348
//   ResourcesDecode::getFileData  0x970578
//
// Marker verdict (workflow grep):
//   send("hook installed: xxtea_decrypt") saat hook terpasang
//   send("hook fired: xxtea_decrypt key=...") tiap xxtea_decrypt fire (dibatasi)

const LIB = "libcocos2dlua.so";
const OFF = {
    xxtea_decrypt: 0x6b4a6c,
    luaLoadBuffer: 0x5abe08,
    setXXTEAKeyAndSign: 0x5aab10,
    decodeData: 0x970448,
    setXXTeaKey: 0x970348,
    getFileData: 0x970578,
};
const EXP = {
    xxtea_decrypt: "_Z13xxtea_decryptPhjS_jPj",
    luaLoadBuffer: "_ZN7cocos2d8LuaStack13luaLoadBufferEP9lua_StatePKciS4_",
    setXXTEAKeyAndSign: "_ZN7cocos2d8LuaStack18setXXTEAKeyAndSignEPKciS2_i",
    decodeData: "_ZN15ResourcesDecode10decodeDataEPhlPl",
    setXXTeaKey: "_ZN15ResourcesDecode11setXXTeaKeyEPKciS1_i",
    getFileData: "_ZN15ResourcesDecode11getFileDataEPKcS1_Pl",
};

let currentChunk = "(unknown)";
let xxteaCount = 0;
let xxteaFullLogged = 0;
const seenKeys = {};
const MAX_FULL = 25;      // fire pertama yang dilog lengkap
const SUMMARY_EVERY = 200; // sesudah itu, ringkasan tiap 200 fire

function hexStr(ptr, len) {
    if (ptr.isNull() || len <= 0 || len > 64) return "";
    try {
        return Array.from(new Uint8Array(ptr.readByteArray(len)))
            .map(b => ("0" + b.toString(16)).slice(-2)).join("");
    } catch (e) { return ""; }
}

function cstr(ptr, len) {
    if (ptr.isNull()) return "";
    try {
        if (len && len > 0 && len < 128) {
            return Array.from(new Uint8Array(ptr.readByteArray(len)))
                .map(c => (c >= 0x20 && c < 0x7f) ? String.fromCharCode(c)
                    : "\\x" + ("0" + c.toString(16)).slice(-2)).join("");
        }
        return ptr.readCString() || "";
    } catch (e) { return ""; }
}

function resolve(name) {
    // Frida 17: static Module.findBaseAddress / Module.findExportByName
    // DIHAPUS — pakai instance dari Process.findModuleByName (cek run 1).
    const m = Process.findModuleByName(LIB);
    if (m === null) return null;
    try {
        const exp = m.findExportByName(EXP[name]);
        if (exp !== null) return exp;
    } catch (e) {}
    return m.base.add(OFF[name]);
}

function hookAll() {
    const m = Process.findModuleByName(LIB);
    if (m === null) { send("log: " + LIB + " belum termuat"); return false; }
    const base = m.base;
    send("log: " + LIB + " base=" + base);
    // Bukti alamat (praktek lanjutan 2026-12-03): log hasil resolve tiap hook
    // — alamat export (kalau ketemu di .dynsym) vs base+offset (fallback).
    // Kalau resolved == base+off, berarti export tidak ketemu dan fallback dipakai.
    for (const name of Object.keys(OFF)) {
        try {
            const r = resolve(name);
            send("log: addr " + name + " resolved=" + (r === null ? "null" : r.toString())
                + " base+off=" + base.add(OFF[name]).toString());
        } catch (e) { send("log: addr " + name + " ERROR: " + e); }
    }

    // 1. Kunci runtime LuaStack (kemungkinan sudah lewat saat attach — tidak masalah)
    try {
        Interceptor.attach(resolve("setXXTEAKeyAndSign"), {
            onEnter: function (args) {
                send("key: LuaStack::setXXTEAKeyAndSign key=" + cstr(args[1], args[2].toInt32())
                    + " keyLen=" + args[2].toInt32() + " keyHex=" + hexStr(args[1], args[2].toInt32())
                    + " sign=" + cstr(args[3], args[4].toInt32()) + " signLen=" + args[4].toInt32());
            }
        });
        send("hook installed: setXXTEAKeyAndSign");
    } catch (e) { send("log: GAGAL hook setXXTEAKeyAndSign: " + e); }

    // 2. Kunci runtime ResourcesDecode
    try {
        Interceptor.attach(resolve("setXXTeaKey"), {
            onEnter: function (args) {
                send("key: ResourcesDecode::setXXTeaKey key=" + cstr(args[1], args[2].toInt32())
                    + " keyLen=" + args[2].toInt32() + " keyHex=" + hexStr(args[1], args[2].toInt32())
                    + " sign=" + cstr(args[3], args[4].toInt32()) + " signLen=" + args[4].toInt32());
            }
        });
        send("hook installed: setXXTeaKey");
    } catch (e) { send("log: GAGAL hook setXXTeaKey: " + e); }

    // 3. xxtea_decrypt — INTI: kunci tiap panggilan + 16 byte pertama plaintext
    try {
        Interceptor.attach(resolve("xxtea_decrypt"), {
            onEnter: function (args) {
                this.data = args[0]; this.len = args[1].toInt32();
                this.key = cstr(args[2], args[3].toInt32());
                this.keyHex = hexStr(args[2], args[3].toInt32());
                this.keyLen = args[3].toInt32();
                this.outLenPtr = args[4];
            },
            onLeave: function (retval) {
                let outLen = 0;
                try { outLen = this.outLenPtr.readU32(); } catch (e) {}
                xxteaCount++;
                const keyId = this.keyHex + ":" + this.keyLen;
                const isNewKey = !(keyId in seenKeys);
                if (isNewKey) {
                    seenKeys[keyId] = 1;
                    let head = "";
                    try {
                        if (!retval.isNull() && outLen > 0)
                            head = hexStr(retval, Math.min(16, outLen));
                    } catch (e) {}
                    send("hook fired: xxtea_decrypt NEWKEY key=" + this.key + " keyLen=" + this.keyLen
                        + " keyHex=" + this.keyHex + " chunk=" + currentChunk
                        + " inLen=" + this.len + " outLen=" + outLen + " head16=" + head);
                    return;
                }
                seenKeys[keyId]++;
                if (xxteaFullLogged < MAX_FULL) {
                    xxteaFullLogged++;
                    let head = "";
                    try {
                        if (!retval.isNull() && outLen > 0)
                            head = hexStr(retval, Math.min(16, outLen));
                    } catch (e) {}
                    send("hook fired: xxtea_decrypt key=" + this.key + " keyLen=" + this.keyLen
                        + " keyHex=" + this.keyHex + " chunk=" + currentChunk
                        + " inLen=" + this.len + " outLen=" + outLen + " head16=" + head);
                } else if (xxteaCount % SUMMARY_EVERY === 0) {
                    send("log: xxtea_decrypt count=" + xxteaCount
                        + " distinctKeys=" + Object.keys(seenKeys).length
                        + " lastChunk=" + currentChunk);
                }
            }
        });
        send("hook installed: xxtea_decrypt");
    } catch (e) { send("log: GAGAL hook xxtea_decrypt: " + e); }

    // 4. luaLoadBuffer — penanda nama chunk .jsc (dibatasi 30 pertama)
    let lbCount = 0;
    try {
        Interceptor.attach(resolve("luaLoadBuffer"), {
            onEnter: function (args) {
                try { currentChunk = args[3].readCString() || "(null)"; } catch (e) {}
                lbCount++;
                if (lbCount <= 30) send("log: [luaLoadBuffer#" + lbCount + "] " + currentChunk);
                else if (lbCount % 200 === 0) send("log: luaLoadBuffer count=" + lbCount + " last=" + currentChunk);
            }
        });
        send("hook installed: luaLoadBuffer");
    } catch (e) { send("log: GAGAL hook luaLoadBuffer: " + e); }

    // 5. decodeData — log ringan, 5 pertama saja
    let ddCount = 0;
    try {
        Interceptor.attach(resolve("decodeData"), {
            onEnter: function (args) { this.inLen = args[1].toInt32(); this.outLenPtr = args[2]; },
            onLeave: function (retval) {
                ddCount++;
                if (ddCount <= 5) {
                    let outLen = 0;
                    try { outLen = this.outLenPtr.readU32(); } catch (e) {}
                    send("log: [decodeData#" + ddCount + "] chunk=" + currentChunk + " inLen=" + this.inLen + " outLen=" + outLen);
                }
            }
        });
        send("hook installed: decodeData");
    } catch (e) { send("log: GAGAL hook decodeData: " + e); }

    // 6. getFileData — nama file, 10 pertama saja
    let gfCount = 0;
    try {
        Interceptor.attach(resolve("getFileData"), {
            onEnter: function (args) {
                try { this.fname = args[0].readCString() || "(null)"; } catch (e) { this.fname = "(?)"; }
                this.sizePtr = args[2];
            },
            onLeave: function (retval) {
                gfCount++;
                if (gfCount <= 10) {
                    let sz = 0;
                    try { sz = this.sizePtr.readU32(); } catch (e) {}
                    send("log: [getFileData#" + gfCount + "] " + this.fname + " size=" + sz);
                }
            }
        });
        send("hook installed: getFileData");
    } catch (e) { send("log: GAGAL hook getFileData: " + e); }

    send("log: hook-dragonball.js semua hook terpasang, menunggu xxtea_decrypt fire");
    return true;
}

// libcocos2dlua.so dimuat ~2,5 detik sesudah launch; attach Frida terjadi
// sesudah wait 120 detik, jadi lib kemungkinan sudah ada. Tetap polling.
let tries = 0;
const timer = setInterval(function () {
    tries++;
    if (Process.findModuleByName(LIB) !== null) {
        clearInterval(timer);
        try { hookAll(); } catch (e) { send("log: hookAll ERROR: " + e); }
    } else if (tries > 120) {
        clearInterval(timer);
        send("log: TIMEOUT: " + LIB + " tidak termuat setelah 120 detik");
    }
}, 1000);
send("log: hook-dragonball.js aktif — menunggu " + LIB);
