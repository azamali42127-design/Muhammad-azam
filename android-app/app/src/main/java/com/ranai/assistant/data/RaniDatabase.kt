package com.ranai.assistant.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "conversations")
data class ConversationEntity(
    @PrimaryKey val id: String,
    val title: String,
    val language: String,
    val updatedAt: Long,
    val syncPending: Boolean = true
)

@Entity(tableName = "chat_messages")
data class ChatMessageEntity(
    @PrimaryKey val id: String,
    val conversationId: String,
    val role: String,
    val content: String,
    val language: String,
    val agent: String,
    val createdAt: Long,
    val syncPending: Boolean = true,
    val syncedAt: Long = 0L
)

@Entity(tableName = "memories")
data class MemoryEntity(
    @PrimaryKey val id: String,
    val keyLabel: String,
    val valueText: String,
    val category: String,
    val approved: Boolean,
    val updatedAt: Long,
    val syncPending: Boolean = true,
    val syncedAt: Long = 0L
)

@Entity(tableName = "reminders")
data class ReminderEntity(
    @PrimaryKey val id: String,
    val title: String,
    val notes: String,
    val triggerAtMillis: Long,
    val repeatInterval: String,
    val completed: Boolean,
    val syncPending: Boolean = true,
    val syncedAt: Long = 0L
)

@Dao
interface RaniDao {
    // --- Conversations ---
    @Query("SELECT * FROM conversations ORDER BY updatedAt DESC")
    fun observeConversations(): Flow<List<ConversationEntity>>

    @Query("SELECT * FROM conversations ORDER BY updatedAt DESC")
    suspend fun getAllConversations(): List<ConversationEntity>

    @Query("SELECT * FROM conversations WHERE id = :id LIMIT 1")
    suspend fun getConversation(id: String): ConversationEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertConversation(conv: ConversationEntity)

    @Query("DELETE FROM conversations WHERE id = :id")
    suspend fun deleteConversation(id: String)

    // --- Chat Messages ---
    @Query("SELECT * FROM chat_messages WHERE conversationId = :convId ORDER BY createdAt ASC")
    fun observeMessages(convId: String): Flow<List<ChatMessageEntity>>

    @Query("SELECT * FROM chat_messages WHERE conversationId = :convId ORDER BY createdAt ASC")
    suspend fun getMessagesList(convId: String): List<ChatMessageEntity>

    @Query("SELECT * FROM chat_messages ORDER BY createdAt DESC LIMIT :limit")
    suspend fun getRecentMessages(limit: Int = 25): List<ChatMessageEntity>

    @Query("SELECT * FROM chat_messages WHERE syncPending = 1 ORDER BY createdAt ASC")
    suspend fun getPendingMessages(): List<ChatMessageEntity>

    @Query("UPDATE chat_messages SET syncPending = 0, syncedAt = :syncedAt WHERE id = :id")
    suspend fun markMessageSynced(id: String, syncedAt: Long = System.currentTimeMillis())

    @Query("SELECT * FROM chat_messages WHERE content LIKE '%' || :query || '%' ORDER BY createdAt DESC LIMIT 20")
    suspend fun searchMessages(query: String): List<ChatMessageEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertMessage(msg: ChatMessageEntity)

    @Query("DELETE FROM chat_messages WHERE conversationId = :convId")
    suspend fun deleteMessagesForConversation(convId: String)

    // --- Long-Term Memories ---
    @Query("SELECT * FROM memories ORDER BY updatedAt DESC")
    fun observeMemories(): Flow<List<MemoryEntity>>

    @Query("SELECT * FROM memories ORDER BY updatedAt DESC")
    suspend fun getMemoriesList(): List<MemoryEntity>

    @Query("SELECT * FROM memories WHERE approved = 1 ORDER BY updatedAt DESC")
    suspend fun getApprovedMemories(): List<MemoryEntity>

    @Query("SELECT * FROM memories WHERE syncPending = 1 ORDER BY updatedAt ASC")
    suspend fun getPendingMemories(): List<MemoryEntity>

    @Query("UPDATE memories SET syncPending = 0, syncedAt = :syncedAt WHERE id = :id")
    suspend fun markMemorySynced(id: String, syncedAt: Long = System.currentTimeMillis())

    @Query("SELECT * FROM memories WHERE approved = 1 AND (keyLabel LIKE '%' || :query || '%' OR valueText LIKE '%' || :query || '%') ORDER BY updatedAt DESC LIMIT 20")
    suspend fun searchMemories(query: String): List<MemoryEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertMemory(item: MemoryEntity)

    @Query("DELETE FROM memories WHERE id = :id")
    suspend fun deleteMemory(id: String)

    // --- Reminders ---
    @Query("SELECT * FROM reminders ORDER BY triggerAtMillis ASC")
    fun observeReminders(): Flow<List<ReminderEntity>>

    @Query("SELECT * FROM reminders ORDER BY triggerAtMillis ASC")
    suspend fun getRemindersList(): List<ReminderEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertReminder(item: ReminderEntity)

    @Query("DELETE FROM reminders WHERE id = :id")
    suspend fun deleteReminder(id: String)
}

@Database(
    entities = [
        ConversationEntity::class,
        ChatMessageEntity::class,
        MemoryEntity::class,
        ReminderEntity::class
    ],
    version = 2,
    exportSchema = false
)
abstract class RaniDatabase : RoomDatabase() {
    abstract fun dao(): RaniDao

    companion object {
        @Volatile
        private var INSTANCE: RaniDatabase? = null

        // Non-destructive migration preserves all existing local SQLite rows.
        private val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS `conversations` (
                        `id` TEXT NOT NULL,
                        `title` TEXT NOT NULL,
                        `language` TEXT NOT NULL,
                        `updatedAt` INTEGER NOT NULL,
                        `syncPending` INTEGER NOT NULL DEFAULT 1,
                        PRIMARY KEY(`id`)
                    )
                    """.trimIndent()
                )
                db.execSQL("ALTER TABLE `chat_messages` ADD COLUMN `syncPending` INTEGER NOT NULL DEFAULT 1")
                db.execSQL("ALTER TABLE `chat_messages` ADD COLUMN `syncedAt` INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE `memories` ADD COLUMN `syncPending` INTEGER NOT NULL DEFAULT 1")
                db.execSQL("ALTER TABLE `memories` ADD COLUMN `syncedAt` INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE `reminders` ADD COLUMN `syncPending` INTEGER NOT NULL DEFAULT 1")
                db.execSQL("ALTER TABLE `reminders` ADD COLUMN `syncedAt` INTEGER NOT NULL DEFAULT 0")
            }
        }

        fun getInstance(context: Context): RaniDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    RaniDatabase::class.java,
                    "rani_assistant.db"
                )
                    .addMigrations(MIGRATION_1_2)
                    .build()
                    .also { INSTANCE = it }
            }
        }
    }
}
