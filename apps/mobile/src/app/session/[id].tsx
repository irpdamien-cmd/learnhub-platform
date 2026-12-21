import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../../api';
import { useMe } from '../../me';
import { Room } from '../../room';
import { Button, Screen, T } from '../../ui';

/** The video room of one personal session. The teacher opens it, then the student can join. */
export default function PersonalSession() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const teacher = useMe().me.role === 'TEACHER';
  const router = useRouter();
  const [room, setRoom] = useState<{ url: string; title: string } | null>(null);
  if (room) {
    return (
      <View style={{ flex: 1 }}>
        <Room url={room.url} title={room.title} />
        <View style={{ padding: 12, gap: 8 }}>
          <Button quiet label="Leave for now" onPress={() => setRoom(null)} />
          {teacher && <Button label="End the session" confirm="The student can no longer join." onPress={async () => { await api('POST', `/sessions/${id}/end`, {}); router.back(); }} />}
        </View>
      </View>
    );
  }
  return (
    <Screen title="Personal session">
      <T>{teacher ? 'You can open the session 15 minutes before it starts. The student can join after that.' : 'You can join once your teacher opens the session, from 15 minutes before it starts.'}</T>
      <T kind="soft">The video service asks for your camera and microphone. You choose if they are on.</T>
      <Button label={teacher ? 'Open the session' : 'Join the session'} onPress={async () => setRoom(await api('POST', `/sessions/${id}/join`, {}))} />
    </Screen>
  );
}
