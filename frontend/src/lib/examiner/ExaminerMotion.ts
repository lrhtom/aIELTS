import type { Avatar, ExaminerRig, Expression } from './rig';

// One instance per conversation. No shared state across tabs or attempts.
export class ExaminerMotion {
  avatar: Avatar = 'female';
  autoRead = true;
  private readonly voices = new Map<Avatar, SpeechSynthesisVoice>();
  lastPrompt = '';
  private rig?: ExaminerRig;
  private talking = false;
  private onReset?: () => void;

  attach(rig: ExaminerRig, resetControls: () => void) {
    this.rig = rig;
    this.onReset = resetControls;
    rig.talk(this.talking);
  }

  detach(rig: ExaminerRig) {
    if (this.rig !== rig) return;
    this.rig = undefined;
    this.onReset = undefined;
    rig.dispose();
  }

  reset() {
    this.rig?.reset();
    this.onReset?.();
  }

  demo() {
    this.reset();
    this.rig?.demo();
  }

  pose(expression: Expression, value: number) {
    if (this.rig?.supports[expression]) this.rig.manual[expression] = value / 100;
  }

  closeup(active: boolean) {
    this.rig?.closeup(active);
  }

  talk(active: boolean) {
    if (active && !this.talking) this.reset();
    this.talking = active;
    this.rig?.talk(active);
  }

  boundary(char: string) {
    if (this.talking && char) this.rig?.boundary(char);
  }

  // Cloud audio has no word marks. Use its actual playhead for an approximate
  // vowel pulse while the rig supplies the source project's syllable rhythm.
  progress(text: string, seconds: number, duration: number) {
    if (!this.talking || !Number.isFinite(duration) || duration <= 0) return;
    this.boundary(text.charAt(Math.floor((text.length * seconds) / duration)));
  }

  preferredVoice(voices: SpeechSynthesisVoice[]) {
    const known = this.voices.get(this.avatar);
    if (known) return known;
    const names =
      this.avatar === 'male'
        ? /Daniel|David|George|Ryan|James|Mark|Guy|\bMale\b/i
        : /Hazel|Kate|Sonia|Zira|Samantha|Susan|Jenny|\bFemale\b/i;
    const english = voices.filter((voice) => /^en[-_]/i.test(voice.lang) && voice.localService);
    const chosen = (
      english.find((voice) => /^en[-_]GB/i.test(voice.lang) && names.test(voice.name)) ??
      english.find((voice) => names.test(voice.name)) ??
      english.find((voice) => /^en[-_]GB/i.test(voice.lang)) ??
      english[0]
    );
    if (chosen) this.voices.set(this.avatar, chosen);
    return chosen;
  }
}
