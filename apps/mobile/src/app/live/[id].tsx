import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { api } from '../../api';
import { Room } from '../../room';
import { Button, Screen, T } from '../../ui';

/** Joining is recorded by LearnHub, and repeated every minute, so the teacher sees real attendance times. */
export default function Live() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [room, setRoom] = useState<{ url: string; title: string; visitId: string | null } | null>(null);
  useEffect(() => {
    if (!room?.visitId) return;
    const ping = () => void api('POST', `/schedule/visits/${room.visitId}`, {}).catch(() => {});
    const t = setInterval(ping, 60_000);
    return () => { clearInterval(t); ping(); };
  }, [room]);
  if (room) return <View style={{ flex: 1 }}><Room url={room.url} title={room.title} /><View style={{ padding: 12 }}><Button label="Leave the class" onPress={() => setRoom(null)} /></View></View>;
  return (
    <Screen title="Live class">
      <T>You can join 15 minutes before the start, once the teacher opens the class.</T>
      <T kind="soft">The video service asks for your camera and microphone. You choose if they are on.</T>
      <Button label="Join the class" onPress={async () => setRoom(await api('POST', `/schedule/lessons/${id}/join`, {}))} />
    </Screen>
  );
}
