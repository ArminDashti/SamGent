package com.samgent.app

import android.content.Context
import android.net.Uri
import android.provider.ContactsContract
import android.provider.Telephony
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

object Collectors {
    private val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
        timeZone = TimeZone.getTimeZone("UTC")
    }

    fun collectSms(context: Context, limit: Int = 200): JSONArray {
        val out = JSONArray()
        val contactNames = mutableMapOf<String, String?>()
        val cursor = context.contentResolver.query(
            Telephony.Sms.CONTENT_URI,
            arrayOf(
                Telephony.Sms._ID,
                Telephony.Sms.ADDRESS,
                Telephony.Sms.BODY,
                Telephony.Sms.DATE,
                Telephony.Sms.TYPE,
            ),
            "${Telephony.Sms.TYPE} = ?",
            arrayOf(Telephony.Sms.MESSAGE_TYPE_INBOX.toString()),
            "${Telephony.Sms.DATE} DESC",
        ) ?: return out

        cursor.use {
            var n = 0
            while (it.moveToNext() && n < limit) {
                val id = it.getLong(0)
                val address = it.getString(1) ?: ""
                val body = it.getString(2) ?: ""
                val date = it.getLong(3)
                val type = it.getInt(4)
                val name = if (contactNames.containsKey(address)) {
                    contactNames[address]
                } else {
                    val lookup = if (address.isBlank()) {
                        null
                    } else {
                        try {
                            context.contentResolver.query(
                                Uri.withAppendedPath(
                                    ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                                    Uri.encode(address),
                                ),
                                arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME),
                                null,
                                null,
                                null,
                            )?.use { contactCursor ->
                                if (contactCursor.moveToFirst()) contactCursor.getString(0) else null
                            }
                        } catch (_: SecurityException) {
                            null
                        }
                    }
                    contactNames[address] = lookup
                    lookup
                }
                val direction = when (type) {
                    Telephony.Sms.MESSAGE_TYPE_SENT -> "sent"
                    else -> "inbox"
                }
                out.put(
                        JSONObject()
                            .put("providerMsgId", id.toString())
                            .put("address", address)
                            .put("name", name ?: JSONObject.NULL)
                        .put("body", body)
                        .put("direction", direction)
                        .put("receivedAt", iso.format(Date(date))),
                )
                n++
            }
        }
        return out
    }
}
