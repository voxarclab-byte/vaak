import { sampleReport } from './analysis.ts'
import { buildOtterNotes } from './otter.ts'
import { assignSpeakers, speakersFromIds } from './speakers.ts'
import type { Meeting, TranslatedPack } from './meetings.ts'
import type { Segment } from './types.ts'

const WHEN = new Date(2026, 10, 11, 9, 30, 0)

const ENGLISH: Segment[] = [
  { start: 0, end: 8, text: 'Priya, the RAG service needs to be in production by end of day.' },
  { start: 12, end: 16, text: "I'll ship the index with the service." },
  { start: 18, end: 26, text: 'The embedding index is still on the staging GPU.' },
  { start: 27, end: 40, text: 'Arjun, fine-tune the LoRA adapter on the Hindi support tickets and have it ready in staging next Friday.' },
  { start: 44, end: 56, text: 'We have not decided whether retrieval stays on pgvector or moves to a dedicated vector database.' },
  { start: 57, end: 66, text: 'The latency SLO for the retrieval step is 300 milliseconds.' },
  { start: 70, end: 78, text: 'Nobody owns the eval harness yet.' },
  { start: 79, end: 90, text: 'Someone should look at the hallucination rate, but I am not assigning that today.' },
  { start: 91, end: 100, text: 'The PRD is in the doc, and I am not giving it a new owner.' },
]

const ORIGINAL: Segment[] = [
  { start: 0, end: 8, text: 'Priya, RAG service ko production mein EOD tak daalna hai.' },
  { start: 12, end: 16, text: 'Main index ko service ke saath ship kar dunga.' },
  { start: 18, end: 26, text: 'Embedding index abhi staging GPU pe hai.' },
  { start: 27, end: 40, text: 'Arjun, Hindi support tickets pe LoRA adapter fine-tune karke next Friday tak staging mein ready rakhna.' },
  { start: 44, end: 56, text: 'pgvector pe hi retrieval rahe ya dedicated vector database lein, yeh decide nahi hua.' },
  { start: 57, end: 66, text: 'Retrieval step ka latency SLO 300 milliseconds hai.' },
  { start: 70, end: 78, text: 'Eval harness ka owner abhi koi nahi hai.' },
  { start: 79, end: 90, text: 'Hallucination rate bhi kisi ko dekhna chahiye, par aaj assign nahi kar raha.' },
  { start: 91, end: 100, text: 'PRD doc mein hai, naya owner nahi diya.' },
]

const HINDI: Segment[] = [
  { start: 0, end: 8, text: 'प्रिया, RAG सेवा को आज के अंत तक प्रोडक्शन में डालना है।' },
  { start: 12, end: 16, text: 'मैं इंडेक्स को सेवा के साथ भेज दूँगा।' },
  { start: 18, end: 26, text: 'एम्बेडिंग इंडेक्स अभी स्टेजिंग GPU पर है।' },
  { start: 27, end: 40, text: 'अर्जुन, हिंदी सपोर्ट टिकटों पर LoRA अडैप्टर को फाइन-ट्यून करके अगले शुक्रवार तक स्टेजिंग में तैयार रखो।' },
  { start: 44, end: 56, text: 'यह तय नहीं हुआ कि खोज pgvector पर रहे या अलग वेक्टर डेटाबेस ले।' },
  { start: 57, end: 66, text: 'खोज चरण की गति सीमा 300 मिलीसेकंड है।' },
  { start: 70, end: 78, text: 'ईवल हार्नेस का मालिक अभी कोई नहीं है।' },
  { start: 79, end: 90, text: 'किसी को हैल्यूसिनेशन दर देखनी चाहिए, पर आज मैं उसे नहीं दे रहा।' },
  { start: 91, end: 100, text: 'PRD दस्तावेज़ में है, नया मालिक नहीं दिया।' },
]

const TAMIL: Segment[] = [
  { start: 0, end: 8, text: 'ப்ரியா, RAG சேவையை இன்று முடிவுக்குள் நேரடி சேவையில் வைக்க வேண்டும்.' },
  { start: 12, end: 16, text: 'இண்டெக்ஸை சேவையுடன் சேர்த்து நான் அனுப்புகிறேன்.' },
  { start: 18, end: 26, text: 'பொருள் அட்டவணை இன்னும் ஒத்திகை GPU-ல் உள்ளது.' },
  { start: 27, end: 40, text: 'அர்ஜுன், இந்தி உதவி டிக்கெட்டுகளில் LoRA துணையை அடுத்த வெள்ளிக்குள் ஒத்திகையில் தயார் செய்.' },
  { start: 44, end: 56, text: 'தேடல் pgvector-ல் இருக்குமா, தனி வெக்டர் தரவுத்தளமா என்று முடிவில்லை.' },
  { start: 57, end: 66, text: 'தேடல் படியின் நேர வாக்குறுதி 300 மில்லி விநாடி.' },
  { start: 70, end: 78, text: 'மதிப்பீட்டு கருவிக்கு இன்னும் உரிமையாளர் இல்லை.' },
  { start: 79, end: 90, text: 'யாராவது பிழை விகிதத்தை பார்க்க வேண்டும், ஆனால் இன்று ஒதுக்கவில்லை.' },
  { start: 91, end: 100, text: 'PRD ஆவணத்தில் உள்ளது, புதிய உரிமையாளர் இல்லை.' },
]

function pack(segments: Segment[], summary: string[], questions: string[], termLines: Array<[string, string, string]>): TranslatedPack {
  return {
    segments,
    summary,
    outline: [
      { start: 0, heading: summary[0] ?? '', detail: segments[0]?.text ?? '' },
      { start: 27, heading: summary[1] ?? '', detail: segments[3]?.text ?? '' },
      { start: 44, heading: summary[2] ?? '', detail: segments[4]?.text ?? '' },
    ],
    actions: [
      { task: segments[0]?.text ?? '', owner: 'Priya', deadline: '11 November 2026 (end of day)' },
      { task: segments[3]?.text ?? '', owner: 'Arjun', deadline: '13 November 2026' },
    ],
    questions,
    terms: termLines.map(([term, plainMeaning, whyItMatters]) => ({ term, plainMeaning, whyItMatters })),
    ratingJustification: summary[2] ?? '',
    improvements: questions.slice(0, 4),
  }
}

export function fixtureMeetings(): Meeting[] {
  const report = sampleReport(WHEN)
  const speakerIds = assignSpeakers(ENGLISH)
  const notes = buildOtterNotes(report, ENGLISH)
  const rag: Meeting = {
    id: 'sample-rag-sync',
    title: 'RAG launch sync',
    createdAt: WHEN.getTime(),
    durationSec: 100,
    languageCode: 'hi',
    languageName: 'Hinglish',
    folder: 'Launch',
    tags: ['rag', 'hindi'],
    sample: true,
    engineLabel: 'Sample fixture',
    originalText: ORIGINAL.map((segment) => segment.text).join(' '),
    englishText: ENGLISH.map((segment) => segment.text).join(' '),
    originalSegments: ORIGINAL,
    englishSegments: ENGLISH,
    speakerIds,
    speakers: speakersFromIds(speakerIds).map((speaker) =>
      speaker.id === 'speaker-1' ? { ...speaker, name: 'Speaker 1' } : { ...speaker, name: 'Speaker 2' },
    ),
    speakerSource: 'approximate',
    notes,
    expert: report,
    highlights: [{ id: 'h1', segmentIndex: 4, note: 'Decision still open' }],
    bookmarks: [{ id: 'b1', timeSec: 44, label: 'Search choice' }],
    chat: [],
    translations: {
      hi: pack(
        HINDI,
        [
          'प्रिया RAG सेवा और इंडेक्स आज प्रोडक्शन में भेजेगी।',
          'अर्जुन हिंदी LoRA अडैप्टर अगले शुक्रवार तक स्टेजिंग में रखेगा।',
          'खोज और गुणवत्ता जाँच का मालिक नहीं है।',
        ],
        ['खोज pgvector पर रहे या अलग डेटाबेस?', 'ईवल हार्नेस का मालिक कौन?'],
        [
          ['RAG', 'जवाब से पहले दस्तावेज़ खोजे जाते हैं, याद से अनुमान नहीं।', 'प्रिया को यही सेवा आज लाइव करनी है।'],
          ['LoRA adapter', 'बड़े मॉडल पर एक छोटी ट्रेनिंग, पूरा मॉडल दोबारा नहीं।', 'अर्जुन इससे हिंदी टिकट सिखाता है।'],
          ['pgvector', 'Postgres के अंदर अर्थ से खोज।', 'दो विकल्पों में से एक, चुना नहीं गया।'],
        ],
      ),
      ta: pack(
        TAMIL,
        [
          'ப்ரியா RAG சேவையையும் அட்டவணையையும் இன்று நேரடியில் வைப்பார்.',
          'அர்ஜுன் இந்தி LoRA துணையை அடுத்த வெள்ளிக்குள் ஒத்திகையில் வைப்பார்.',
          'தேடல் மற்றும் தர சோதனைக்கு உரிமையாளர் இல்லை.',
        ],
        ['தேடல் pgvector-லா, தனி தரவுத்தளமா?', 'மதிப்பீட்டு கருவிக்கு யார் உரிமையாளர்?'],
        [
          ['RAG', 'பதிலுக்கு முன் ஆவணம் தேடப்படும், நினைவிலிருந்து யூகம் இல்லை.', 'ப்ரியா இதை இன்று நேரடியில் வைக்க வேண்டும்.'],
          ['LoRA adapter', 'பெரிய மாதிரிக்கு ஒரு சிறிய பயிற்சி துணை.', 'அர்ஜுன் இதனால் இந்தி டிக்கெட் கற்பிக்கிறார்.'],
          ['pgvector', 'Postgres-க்குள் பொருள் தேடல்.', 'இரண்டு வழிகளில் ஒன்று, முடிவில்லை.'],
        ],
      ),
    },
    status: 'ready',
  }

  const reviewSegments: Segment[] = [
    { start: 0, end: 6, text: 'Ship the mobile capture fix before Thursday standup.' },
    { start: 8, end: 14, text: 'No owner yet for the offline playback bug.' },
  ]
  const reviewReport = {
    ...report,
    executiveSummary: ['Mobile capture ships before Thursday standup.', 'Offline playback still has no owner.'],
    terms: [],
    actions: [
      { task: 'Ship the mobile capture fix.', owner: 'Not stated', deadline: 'No deadline stated' },
      { task: 'Own the offline playback bug.', owner: 'Not stated', deadline: 'No deadline stated' },
    ],
    rating: 6,
    ratingJustification: 'One fix has a day. Playback still has no name.',
    improvements: ['Name an owner for offline playback.'],
    sample: true,
    providerLabel: 'Sample fixture',
  }
  const reviewIds = assignSpeakers(reviewSegments)
  const review: Meeting = {
    id: 'sample-mobile-review',
    title: 'Mobile capture review',
    createdAt: WHEN.getTime() - 86_400_000,
    durationSec: 14,
    languageCode: 'en',
    languageName: 'English',
    folder: 'Product',
    tags: ['mobile'],
    sample: true,
    engineLabel: 'Sample fixture',
    originalText: reviewSegments.map((segment) => segment.text).join(' '),
    englishText: reviewSegments.map((segment) => segment.text).join(' '),
    originalSegments: reviewSegments,
    englishSegments: reviewSegments,
    speakerIds: reviewIds,
    speakers: speakersFromIds(reviewIds),
    speakerSource: 'approximate',
    notes: buildOtterNotes(reviewReport, reviewSegments),
    expert: reviewReport,
    highlights: [],
    bookmarks: [],
    chat: [],
    translations: {},
    status: 'ready',
  }
  return [rag, review]
}
