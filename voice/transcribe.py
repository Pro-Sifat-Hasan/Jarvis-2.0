"""transcribe.py <model folder> <audio file> [hint words]   prints the text, offline."""
import os
import sys

os.environ["HF_HUB_OFFLINE"] = "1"
from faster_whisper import WhisperModel

sys.stdout.reconfigure(encoding="utf-8")
model = WhisperModel(sys.argv[1], device="cpu", compute_type="int8", cpu_threads=max(2, (os.cpu_count() or 4) // 2))
hint = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else None
segments, _ = model.transcribe(sys.argv[2], beam_size=5, vad_filter=True, condition_on_previous_text=False, initial_prompt=hint)
print(" ".join(s.text.strip() for s in segments))
