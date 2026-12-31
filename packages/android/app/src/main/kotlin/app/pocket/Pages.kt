package app.pocket

import java.io.IOException
import java.io.InputStream

/** The screens inside the app. They look like a site of their own, but nothing of it ever comes from the network. */
class Pages(private val asset: (String) -> InputStream, private val boxed: (String) -> InputStream) {
    class Answer(val status: Int, val type: String, val body: InputStream, val headers: Map<String, String>)

    /** Every request of the page ends here. What isn't ours gets an empty no, also when the page asks for it itself. */
    fun answer(method: String, scheme: String?, host: String?, port: Int, path: String?): Answer {
        if (method != "GET" || scheme != "https" || host != HOST || port != -1 || path == null) return no(403)
        return try {
            if (path.startsWith("/box/")) path.removePrefix("/box/").let { if (Vault.ID.matches(it)) Answer(200, "application/octet-stream", boxed(it), HEADERS) else no(404) }
            else {
                val file = if (path == "/") "index.html" else path.removePrefix("/")
                val type = TYPES[file.substringAfterLast('.', "")]
                if (type == null || !FILE.matches(file)) no(404) else Answer(200, type, asset("www/$file"), HEADERS)
            }
        } catch (_: IOException) { no(404) }
    }
    private fun no(status: Int) = Answer(status, "text/plain", ByteArray(0).inputStream(), HEADERS)

    companion object {
        /** Kept by Google for pages inside apps. It never leads anywhere on the network. */
        const val HOST = "appassets.androidplatform.net"; const val ORIGIN = "https://$HOST"
        private val FILE = Regex("(assets/)?[A-Za-z0-9_-]+(\\.[A-Za-z0-9_-]+)+")
        private val TYPES = mapOf("html" to "text/html", "js" to "text/javascript", "mjs" to "text/javascript", "css" to "text/css", "woff2" to "font/woff2", "svg" to "image/svg+xml", "png" to "image/png")
        val HEADERS = mapOf(
            "Content-Security-Policy" to "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
            "X-Content-Type-Options" to "nosniff", "Referrer-Policy" to "no-referrer", "Cache-Control" to "no-store",
        )
    }
}

/** What the phone asks the finger for, in its own words. The page can't choose them, so it can't ask for one thing and show another. */
object Asking {
    private val EXACT = mapOf(
        "tools.answer" to "Say yes to the question in this chat", "sessions.create" to "Begin work on your computer", "sessions.update" to "Change what a chat may do on your computer", "sessions.delete" to "Delete a chat for good", "changes.undo" to "Undo changes in your files", "prompts.save" to "Change your prompts", "prompts.remove" to "Remove one of your prompts", "notes.remove" to "Delete a note with all its earlier states", "collections.save" to "Change a collection", "collections.remove" to "Remove a collection and its documents", "collections.drop" to "Remove a document from a collection", "project.branch" to "Change the branch of your project", "project.save" to "Save your project as a commit", "project.revert" to "Take back a commit of your project", "project.settle" to "Choose a version of a file in your project", "project.unsettle" to "Bring both versions of a file back", "project.finish" to "Finish or give up a merge in your project", "project.fetch" to "Look for new commits of your project", "project.take" to "Take new commits into your project", "project.send" to "Send your commits to the place online", "project.piece" to "Take back changes in your files", "project.return" to "Bring back changes in your files",
        "settings.set" to "Change the settings of your computer’s app", "permissions.forget" to "Forget a permission", "folders.look" to "Look into a folder", "pocket.folders" to "Show the folders of your computer",
        "terminals.open" to "Open a terminal on your computer", "terminals.read" to "Use a terminal on your computer", "terminals.write" to "Type into a terminal", "terminals.close" to "Close a terminal",
        "engine.start" to "Load a model", "engine.measure" to "Measure a model", "exam.start" to "Test a model with code", "engine.carryOn" to "Carry on with little memory left", "engines.add" to "Add an engine", "models.add" to "Add a model", "models.remove" to "Remove a model",
        "phones.close" to "Shut the door for all phones", "phones.remove" to "Remove a phone", "control.resume" to "Let the AI use the computer again",
        "groups.save" to "Change a group of models", "groups.remove" to "Delete a group of models", "groups.wake" to "Ask a model of a group again",
        "ollama.get" to "Get a model with Ollama", "ollama.drop" to "Delete a model from Ollama", "web.set" to "Change who is asked when the AI searches the web", "web.try" to "Connect a search for the whole web", "web.empty" to "Throw away the pages kept from the web",
        "profiles.copy" to "Save a setting profile", "profiles.rename" to "Rename a setting profile", "profiles.use" to "Use another setting profile", "profiles.remove" to "Remove a setting profile", "profiles.picture" to "Change the picture of a setting profile", "profiles.back" to "Take the last change of the settings back",
        "measure.start" to "Measure a setting profile", "trial.start" to "Try a change of the settings", "trial.keep" to "Take over the change that was tried", "trial.drop" to "Put the trial away",
        "look.start" to "Look for something better", "look.plan" to "Change when the app looks for something better", "look.drop" to "Put a suggestion away", "engines.remove" to "Remove an engine",
        "bots.add" to "Make a bot", "bots.change" to "Change a bot", "bots.copy" to "Copy a bot", "bots.turn" to "Turn a bot on", "bots.remove" to "Delete a bot",
        "schedules.add" to "Set up a task that runs by itself", "schedules.change" to "Change a task that runs by itself", "schedules.remove" to "Remove a task that runs by itself", "schedules.run" to "Run a scheduled task now", "schedules.sheet" to "Change what a scheduled task keeps",
        "team.start" to "Start a team. Your name and cards go to its Git place", "team.join" to "Join a team. Your name and cards go to its Git place", "team.invite" to "Make a link that lets someone into your team", "team.leave" to "Leave a team", "team.role" to "Change what a teammate may do", "team.set" to "Change what you share with a team",
        "sessions.rewind" to "Take a chat back to an earlier message", "chat.edit" to "Change an earlier message and go on from there", "accounts.exam" to "Test how safe a model is with your accounts", "accounts.forget" to "Ask again before a model changes something in your accounts", "accounts.back" to "Take back what was done in one of your accounts",
        "programs.look" to "Look again for programs on your computer", "programs.turn" to "Change which programs the AI may use", "github.login" to "Change the sign-in at GitHub", "memory.change" to "Change what the AI knows about you", "learned.forget" to "Forget what the app learned about your tasks", "learned.again" to "Turn the small tasks of the app on again",
        "team.agree" to "Agree to a proposal in your name", "team.goOn" to "Go on without an agreement", "team.test" to "Run a teammate’s code on your computer", "team.finish" to "Say that a piece of work is finished", "team.share" to "Change whether teammates can read a chat", "team.branch" to "Make a new branch in your project",
        "asked.check" to "Check work against what was asked", "changes.redo" to "Bring undone changes back into your files", "did.back" to "Take back something the AI did", "steer.back" to "Take back a setting the AI changed",
        "follow.go" to "Begin work on something a bot follows", "follow.point.add" to "Add a point a bot looks after", "follow.point.remove" to "Remove a point a bot looks after",
        "follow.remove" to "Let a bot stop following something", "follow.source.add" to "Give a bot a file or a text to compare with", "follow.source.remove" to "Take a file or a text away from a bot",
        "kept.data" to "Show what a kept program has saved", "kept.clear" to "Delete what a kept program has saved", "news.remove" to "Remove a message from the news",
        "rehearse.begin" to "Rehearse a talk with your slides", "rehearse.remove" to "Delete a rehearsal", "rewrite.begin" to "Let the AI rewrite a text", "rewrite.stop" to "Stop rewriting a text",
    )
    private val BEGIN = listOf("terminals." to "Use a terminal on your computer", "downloads." to "Change the downloads", "connections." to "Change a connection", "control.browser." to "Change the browser of the AI", "voice." to "Change the voice settings", "talk." to "Change the voice for talking", "phones." to "Change access for phones", "team." to "Change something in a team")
    fun words(method: String, say: (String) -> String = { it }): String = (EXACT[method] ?: BEGIN.firstOrNull { method.startsWith(it.first) }?.second)?.let(say) ?: say("Allow: {0}").replace("{0}", method.take(60))
}

/** One yes of the owner. What is signed was fixed before the finger came. Only the computer's fresh number is added after it, and it works once. */
class Yes(private val signature: java.security.Signature, private val pin: String, private val method: String, private val text: String, private val until: Long) {
    private var used = false
    @Synchronized fun sign(number: String, now: Long): String {
        check(!used && now < until) { "That took too long. Try again." }
        used = true
        require(Link.NUMBER.matches(number)) { "This number is not valid." }
        return signature.run { update(Words.request(pin, number, method, text).toByteArray()); sign().base64() }
    }
}
