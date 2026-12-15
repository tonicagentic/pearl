// Synthetic eval helper only. No network, user data or persistent model session.
import Foundation
import FoundationModels
import NaturalLanguage

func emit(_ result: [String: Any]) throws {
    let data = try JSONSerialization.data(withJSONObject: result)
    FileHandle.standardOutput.write(data + Data([10]))
}

let embedding = NLEmbedding.sentenceEmbedding(for: .english)
while let line = readLine() {
    do {
        if let request = try JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: String] {
            if let text = request["embed"], let vector = embedding?.vector(for: text) {
                try emit(["vector": vector])
            } else if let prompt = request["prompt"] {
                let session = LanguageModelSession()
                let start = ProcessInfo.processInfo.systemUptime
                var first: Double?
                var answer = ""
                for try await part in session.streamResponse(to: prompt, options: GenerationOptions(
                    sampling: .greedy, maximumResponseTokens: 64
                )) {
                    answer = part.content
                    if first == nil && !answer.isEmpty {
                        first = (ProcessInfo.processInfo.systemUptime - start) * 1000
                    }
                }
                try emit(["text": answer, "firstMs": first ?? -1])
            } else {
                try emit(["error": "Local embeddings unavailable"])
            }
        }
    } catch {
        try emit(["error": String(describing: error)])
    }
}
