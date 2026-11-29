import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashSync } from 'bcryptjs';

const db = new PrismaClient();

async function main() {
  const demo = process.argv.includes('--demo');

  // 管理员账号（首个注册用户也会自动成为 ADMIN）
  const existingAdmin = await db.user.findUnique({ where: { email: 'admin@demo.cn' } });
  if (!existingAdmin) {
    await db.user.create({
      data: {
        email: 'admin@demo.cn',
        passwordHash: hashSync('admin123', 10),
        name: '系统管理员',
        studentId: '00000001',
        role: 'ADMIN',
      },
    });
  }
  console.log('🔑 管理员账号：admin@demo.cn / admin123');

  if (!demo) return;

  // ---- 演示数据 ----
  await db.notification.deleteMany({});
  await db.meetupParticipant.deleteMany({});
  await db.meetup.deleteMany({});
  await db.reply.deleteMany({});
  await db.post.deleteMany({});
  await db.booking.deleteMany({});
  await db.analysisTask.deleteMany({});
  await db.match.deleteMany({});
  await db.group.deleteMany({});
  await db.team.deleteMany({});
  await db.registration.deleteMany({});
  await db.tournament.deleteMany({});
  await db.user.deleteMany({ where: { email: { endsWith: '@player.demo.cn' } } });

  const names = [
    '陈一鸣', '林晓峰', '王雨薇', '李思远', '赵天宇', '周子墨',
    '吴悠', '郑安琪', '孙浩然', '钱多多', '冯乐瑶', '褚天翊',
  ];
  const players = [];
  for (let i = 0; i < names.length; i++) {
    const email = `player${i + 1}@player.demo.cn`;
    players.push(
      await db.user.upsert({
        where: { email },
        update: {},
        create: {
          email,
          passwordHash: hashSync('player123', 10),
          name: names[i],
          studentId: `2024${String(10001 + i)}`,
          gender: i % 2 === 0 ? 'MALE' : 'FEMALE',
        },
      }),
    );
  }

  const tournament = await db.tournament.create({
    data: {
      name: '演示 · 校园羽毛球新生杯',
      description:
        '12 人单打，4 组循环，每组前 2 名出线进入淘汰赛。\n默认采用 BWF 2027 年 1 月起施行的 3×15 新计分制；2027 年前的赛事可切换为 3×21。',
      type: 'SINGLES',
      format: 'GROUP_KNOCKOUT',
      rulesId: 'BWF_15',
      venue: '校体育馆',
      courtCount: 3,
      maxPlayers: 32,
      groupCount: 4,
      advancePerGroup: 2,
      startDate: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      registrationDeadline: new Date(Date.now() + 3 * 24 * 3600 * 1000),
      organizerId: existingAdmin?.id ?? (await db.user.findFirst({ where: { role: 'ADMIN' } }))!.id,
      status: 'REGISTRATION',
    },
  });

  for (const p of players) {
    await db.registration.create({
      data: { tournamentId: tournament.id, userId: p.id, status: 'PENDING' },
    });
  }

  // 场馆（幂等：按名称 upsert）
  await db.venue.upsert({
    where: { name: '天健球馆' },
    update: { courtCount: 3 },
    create: { name: '天健球馆', location: '天健楼负一层', courtCount: 3 },
  });
  await db.venue.upsert({
    where: { name: '行健球馆' },
    update: { courtCount: 8 },
    create: { name: '行健球馆', location: '行健体育中心 2F', courtCount: 8 },
  });
  console.log('🏟️ 场馆已就绪：天健球馆（3 片）· 行健球馆（8 片）');

  // 演示帖子
  const postCount = await db.post.count();
  if (postCount === 0) {
    const post1 = await db.post.create({
      data: {
        authorId: players[0].id,
        category: '约球',
        title: '周三晚上天健球馆约球，缺 3 人，水平不限',
        content:
          '如题，周三 19:00-21:00 已经约好天健 2 号场，目前 1 个人，缺 3 个搭子。\n水平不限，主打快乐羽毛球，来的在下面留言！',
      },
    });
    await db.reply.create({
      data: { postId: post1.id, authorId: players[1].id, content: '算我一个！我带球，水平一般般 🏸' },
    });
    await db.post.update({ where: { id: post1.id }, data: { replyCount: 1 } });

    const post2 = await db.post.create({
      data: {
        authorId: players[2].id,
        category: '装备',
        title: '新人求推荐：400 预算买什么拍子？',
        content: '新手刚入坑，打了一个月，想换支入门拍，预算 400 左右，求各位大佬推荐？磅数拉多少合适？',
      },
    });
    await db.reply.create({
      data: {
        postId: post2.id,
        authorId: players[3].id,
        content: '400 预算建议直接看胜利的挑战者 9500，新手神拍；磅数女生 22-24，男生 24-26 起步。',
      },
    });
    await db.reply.create({
      data: {
        postId: post2.id,
        authorId: players[4].id,
        content: '同推荐 9500，或者李宁 WS72，轻拍对手腕友好。线去天健旁边那家拉就行，老板靠谱。',
      },
    });
    await db.post.update({ where: { id: post2.id }, data: { replyCount: 2 } });
    console.log('💬 演示帖子已创建（2 帖 3 回复）');
  }

  console.log(`🏸 演示赛事已创建（12 名选手待审核）`);
  console.log(`   登录 admin@demo.cn 后到「组织者后台」审核报名并生成赛程`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
