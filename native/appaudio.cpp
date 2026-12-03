// appaudio.exe <pid>
// 指定したプロセス(とその子プロセス)が出している音だけを、WASAPI のプロセス単位ループバックで取得し、
// 48kHz / 16bit / 2ch の生PCMを標準出力へ流す。Windows 10 2004 以降。
#include <windows.h>
#include <audioclient.h>
#include <audioclientactivationparams.h>
#include <mmdeviceapi.h>
#include <io.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>

class Handler : public IActivateAudioInterfaceCompletionHandler, public IAgileObject {
  LONG ref = 1;
public:
  HANDLE ev = CreateEventW(nullptr, FALSE, FALSE, nullptr);
  HRESULT hr = E_FAIL;
  IAudioClient* client = nullptr;
  STDMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
    if (riid == __uuidof(IUnknown) || riid == __uuidof(IActivateAudioInterfaceCompletionHandler)) { *ppv = static_cast<IActivateAudioInterfaceCompletionHandler*>(this); }
    else if (riid == __uuidof(IAgileObject)) { *ppv = static_cast<IAgileObject*>(this); }
    else { *ppv = nullptr; return E_NOINTERFACE; }
    AddRef(); return S_OK;
  }
  STDMETHODIMP_(ULONG) AddRef() override { return InterlockedIncrement(&ref); }
  STDMETHODIMP_(ULONG) Release() override { LONG r = InterlockedDecrement(&ref); if (!r) delete this; return r; }
  STDMETHODIMP ActivateCompleted(IActivateAudioInterfaceAsyncOperation* op) override {
    HRESULT act = E_FAIL; IUnknown* unk = nullptr;
    hr = op->GetActivateResult(&act, &unk);
    if (SUCCEEDED(hr)) hr = act;
    if (SUCCEEDED(hr) && unk) { hr = unk->QueryInterface(__uuidof(IAudioClient), (void**)&client); unk->Release(); }
    SetEvent(ev);
    return S_OK;
  }
};

static int fail(const char* what, HRESULT hr) { fprintf(stderr, "appaudio: %s failed 0x%08lx\n", what, (unsigned long)hr); return 2; }

int wmain(int argc, wchar_t** argv) {
  if (argc < 2) { fprintf(stderr, "usage: appaudio <pid>\n"); return 1; }
  DWORD pid = (DWORD)_wtoi(argv[1]);
  _setmode(_fileno(stdout), _O_BINARY);
  HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
  if (FAILED(hr)) return fail("CoInitializeEx", hr);

  AUDIOCLIENT_ACTIVATION_PARAMS ap = {};
  ap.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
  ap.ProcessLoopbackParams.TargetProcessId = pid;
  ap.ProcessLoopbackParams.ProcessLoopbackMode = PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE;
  PROPVARIANT pv = {};
  pv.vt = VT_BLOB; pv.blob.cbSize = sizeof(ap); pv.blob.pBlobData = (BYTE*)&ap;

  Handler* h = new Handler();
  IActivateAudioInterfaceAsyncOperation* op = nullptr;
  hr = ActivateAudioInterfaceAsync(VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK, __uuidof(IAudioClient), &pv, h, &op);
  if (FAILED(hr)) return fail("ActivateAudioInterfaceAsync", hr);
  if (WaitForSingleObject(h->ev, 5000) != WAIT_OBJECT_0) return fail("activate timeout", E_FAIL);
  if (FAILED(h->hr) || !h->client) return fail("activate result", h->hr);
  IAudioClient* ac = h->client;

  WAVEFORMATEX fmt = {};
  fmt.wFormatTag = WAVE_FORMAT_PCM; fmt.nChannels = 2; fmt.nSamplesPerSec = 48000; fmt.wBitsPerSample = 16;
  fmt.nBlockAlign = fmt.nChannels * fmt.wBitsPerSample / 8; fmt.nAvgBytesPerSec = fmt.nSamplesPerSec * fmt.nBlockAlign;
  hr = ac->Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, 200000, 0, &fmt, nullptr);
  if (FAILED(hr)) return fail("Initialize", hr);
  HANDLE evt = CreateEventW(nullptr, FALSE, FALSE, nullptr);
  hr = ac->SetEventHandle(evt);
  if (FAILED(hr)) return fail("SetEventHandle", hr);
  IAudioCaptureClient* cap = nullptr;
  hr = ac->GetService(__uuidof(IAudioCaptureClient), (void**)&cap);
  if (FAILED(hr)) return fail("GetService", hr);
  hr = ac->Start();
  if (FAILED(hr)) return fail("Start", hr);
  fprintf(stderr, "appaudio: capturing pid %lu\n", (unsigned long)pid);

  static BYTE zeros[48000 * 4 / 10] = {};
  for (;;) {
    DWORD w = WaitForSingleObject(evt, 100);
    if (w == WAIT_TIMEOUT) continue;
    UINT32 n = 0;
    while (SUCCEEDED(cap->GetNextPacketSize(&n)) && n > 0) {
      BYTE* data = nullptr; UINT32 frames = 0; DWORD flags = 0;
      if (FAILED(cap->GetBuffer(&data, &frames, &flags, nullptr, nullptr))) break;
      size_t bytes = (size_t)frames * 4;
      const BYTE* src = (flags & AUDCLNT_BUFFERFLAGS_SILENT) ? zeros : data;
      size_t off = 0;
      while (off < bytes) { size_t c = bytes - off > sizeof(zeros) ? sizeof(zeros) : bytes - off; if (fwrite((flags & AUDCLNT_BUFFERFLAGS_SILENT) ? zeros : src + off, 1, c, stdout) != c) { cap->ReleaseBuffer(frames); return 0; } off += c; }
      fflush(stdout);
      cap->ReleaseBuffer(frames);
    }
  }
}
