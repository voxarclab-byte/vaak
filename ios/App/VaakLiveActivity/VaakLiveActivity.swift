import ActivityKit
import SwiftUI
import WidgetKit

struct VaakRecordingLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: VaakRecordingAttributes.self) { context in
            HStack(spacing: 8) {
                Image(systemName: "mic.fill")
                Text(context.attributes.title)
                    .font(.headline)
                Spacer()
                Text(context.state.startedAt, style: .timer)
                    .font(.title3.monospacedDigit())
                    .multilineTextAlignment(.trailing)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .activityBackgroundTint(Color(red: 0.08, green: 0.07, blue: 0.06))
            .activitySystemActionForegroundColor(Color(red: 0.88, green: 0.48, blue: 0.30))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Image(systemName: "mic.fill")
                }
                DynamicIslandExpandedRegion(.center) {
                    Text("Vaak is recording")
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(context.state.startedAt, style: .timer)
                        .monospacedDigit()
                }
            } compactLeading: {
                Image(systemName: "mic.fill")
            } compactTrailing: {
                Text(context.state.startedAt, style: .timer)
                    .monospacedDigit()
                    .frame(maxWidth: 48)
            } minimal: {
                Image(systemName: "mic.fill")
            }
        }
    }
}

@main
struct VaakLiveActivityBundle: WidgetBundle {
    var body: some Widget {
        VaakRecordingLiveActivity()
    }
}
