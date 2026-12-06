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
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "chat_messages")
data class ChatMessageEntity(
    @PrimaryKey val id: String,
    val conversationId: String,
    val role: String,
    val content: String,
    val language: String,
    val agent: String,
    val createdAt: Long
)

@Entity(tableName = "memories")
data class MemoryEntity(
    @PrimaryKey val id: String,
    val keyLabel: String,
    val valueText: String,
    val category: String,
    val approved: Boolean,
    val updatedAt: Long
)

@Entity(tableName = "reminders")
data class ReminderEntity(
    @PrimaryKey val id: String,
    val title: String,
    val notes: String,
    val triggerAtMillis: Long,
    val repeatInterval: String,
    val completed: Boolean
)

@Dao
interface RaniDao {
    @Query("SELECT * FROM chat_messages WHERE conversationId = :convId ORDER BY createdAt ASC")
    fun observeMessages(convId: String): Flow<List<ChatMessageEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertMessage(msg: ChatMessageEntity)

    @Query("SELECT * FROM memories ORDER BY updatedAt DESC")
    fun observeMemories(): Flow<List<MemoryEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertMemory(item: MemoryEntity)

    @Query("DELETE FROM memories WHERE id = :id")
    suspend fun deleteMemory(id: String)

    @Query("SELECT * FROM reminders ORDER BY triggerAtMillis ASC")
    fun observeReminders(): Flow<List<ReminderEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertReminder(item: ReminderEntity)

    @Query("DELETE FROM reminders WHERE id = :id")
    suspend fun deleteReminder(id: String)
}

@Database(
    entities = [ChatMessageEntity::class, MemoryEntity::class, ReminderEntity::class],
    version = 1,
    exportSchema = false
)
abstract class RaniDatabase : RoomDatabase() {
    abstract fun dao(): RaniDao

    companion object {
        @Volatile
        private var INSTANCE: RaniDatabase? = null

        fun getInstance(context: Context): RaniDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    RaniDatabase::class.java,
                    "rani_assistant.db"
                ).build().also { INSTANCE = it }
            }
        }
    }
}
